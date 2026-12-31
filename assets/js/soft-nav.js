(function (root) {
	var NON_HTML_EXT_RE =
		/\.(xml|opml|svg|png|jpe?g|gif|webp|ico|pdf|zip|gz|tar|mp3|wav|ogg|m4a|m3u8|mp4|webm|json|txt|css|js)$/i;

	function shouldSoftNavigate(linkInfo, currentHref) {
		if (!linkInfo || typeof linkInfo.href !== "string") {
			return false;
		}
		var rawHref = linkInfo.href.trim();
		if (!rawHref) {
			return false;
		}
		if (linkInfo.download || linkInfo.noSoftNav) {
			return false;
		}
		var targetAttr = typeof linkInfo.target === "string" ? linkInfo.target.trim().toLowerCase() : "";
		if (targetAttr && targetAttr !== "_self") {
			return false;
		}

		var current;
		var target;
		try {
			current = new URL(currentHref);
			target = new URL(rawHref, current.href);
		} catch (err) {
			return false;
		}

		if (target.protocol !== "http:" && target.protocol !== "https:") {
			return false;
		}
		if (target.origin !== current.origin) {
			return false;
		}
		if (NON_HTML_EXT_RE.test(target.pathname)) {
			return false;
		}
		if (
			target.pathname === current.pathname &&
			target.search === current.search &&
			target.hash !== ""
		) {
			return false;
		}

		return true;
	}

	function extractMetaUpdates(doc) {
		if (!doc) {
			return { title: "", description: null, canonical: null };
		}
		var title = typeof doc.title === "string" ? doc.title : "";
		var descEl =
			typeof doc.querySelector === "function" ? doc.querySelector('meta[name="description"]') : null;
		var canonicalEl =
			typeof doc.querySelector === "function" ? doc.querySelector('link[rel="canonical"]') : null;

		return {
			title: title,
			description: descEl && typeof descEl.getAttribute === "function" ? descEl.getAttribute("content") : null,
			canonical:
				canonicalEl && typeof canonicalEl.getAttribute === "function" ? canonicalEl.getAttribute("href") : null
		};
	}

	var exportsObj = {
		NON_HTML_EXT_RE: NON_HTML_EXT_RE,
		shouldSoftNavigate: shouldSoftNavigate,
		extractMetaUpdates: extractMetaUpdates
	};

	if (typeof module !== "undefined" && module.exports) {
		module.exports = exportsObj;
	}

	if (
		typeof document === "undefined" ||
		typeof window === "undefined" ||
		typeof fetch !== "function" ||
		typeof DOMParser === "undefined" ||
		!window.history ||
		typeof window.history.pushState !== "function"
	) {
		return;
	}

	var contentEl = document.getElementById("content");
	if (!contentEl) {
		return;
	}

	var announcer = document.getElementById("a11y-announcer");
	var dialog = document.getElementById("shortcuts-dialog");
	var navRequestId = 0;
	var activeAbortController = null;

	function normalizePath(path) {
		if (!path) {
			return "/";
		}
		return path.length > 1 ? path.replace(/\/+$/, "") : path;
	}

	function executeContentScripts(container) {
		var scripts = Array.prototype.slice.call(container.querySelectorAll("script"));
		for (var i = 0; i < scripts.length; i++) {
			var oldScript = scripts[i];
			var newScript = document.createElement("script");
			for (var j = 0; j < oldScript.attributes.length; j++) {
				var attr = oldScript.attributes[j];
				if (attr.name.toLowerCase() === "defer") {
					continue;
				}
				newScript.setAttribute(attr.name, attr.value);
			}
			newScript.async = false;
			if (!newScript.hasAttribute("src")) {
				newScript.textContent = oldScript.textContent;
			}
			if (oldScript.parentNode) {
				oldScript.parentNode.replaceChild(newScript, oldScript);
			}
		}
	}

	function syncMeta(meta) {
		if (!meta) {
			return;
		}
		if (meta.title) {
			document.title = meta.title;
		}
		if (meta.description !== null) {
			var descEl = document.querySelector('meta[name="description"]');
			if (descEl) {
				descEl.setAttribute("content", meta.description);
			}
		}
		if (meta.canonical !== null) {
			var canonicalEl = document.querySelector('link[rel="canonical"]');
			if (canonicalEl) {
				canonicalEl.setAttribute("href", meta.canonical);
			}
		}
	}

	function syncMobileMenu(pathname) {
		var select = document.querySelector("select.mnav");
		if (!select || !select.options) {
			return;
		}
		var targetNorm = normalizePath(pathname);
		for (var i = 0; i < select.options.length; i++) {
			var val = select.options[i].value;
			if (!val || val === "undefined") {
				continue;
			}
			try {
				var optUrl = new URL(val, window.location.href);
				if (normalizePath(optUrl.pathname) === targetNorm) {
					select.selectedIndex = i;
					return;
				}
			} catch (err) {}
		}
	}

	function scrollAfterNavigation(hash, pushState) {
		if (hash) {
			var id = hash.slice(1);
			var target = id ? document.getElementById(decodeURIComponent(id)) : null;
			if (target && typeof target.scrollIntoView === "function") {
				target.scrollIntoView({ behavior: "instant" });
				return;
			}
		}
		if (pushState) {
			window.scrollTo({ top: 0, left: 0, behavior: "instant" });
		}
	}

	function fallbackNavigate(url) {
		window.location.assign(url);
	}

	function navigateTo(rawUrl, options) {
		var opts = options || {};
		var pushState = opts.pushState !== false;

		var targetUrl;
		try {
			targetUrl = new URL(rawUrl, window.location.href);
		} catch (err) {
			return Promise.resolve(false);
		}

		navRequestId += 1;
		var reqId = navRequestId;

		if (activeAbortController && typeof activeAbortController.abort === "function") {
			activeAbortController.abort();
		}
		activeAbortController = typeof AbortController === "function" ? new AbortController() : null;

		var fetchOpts = {
			credentials: "same-origin",
			headers: { "X-Requested-With": "soft-nav" }
		};
		if (activeAbortController) {
			fetchOpts.signal = activeAbortController.signal;
		}

		return fetch(targetUrl.href, fetchOpts)
			.then(function (response) {
				if (reqId !== navRequestId) {
					return false;
				}
				var contentType = response.headers ? response.headers.get("content-type") || "" : "";
				if (!response.ok || (contentType && contentType.toLowerCase().indexOf("text/html") === -1)) {
					fallbackNavigate(targetUrl.href);
					return false;
				}
				return response.text().then(function (html) {
					if (reqId !== navRequestId) {
						return false;
					}
					var parser = new DOMParser();
					var nextDoc = parser.parseFromString(html, "text/html");
					var nextContent = nextDoc ? nextDoc.getElementById("content") : null;
					if (!nextContent) {
						fallbackNavigate(targetUrl.href);
						return false;
					}

					var finalUrl = targetUrl.href;
					if (response.url) {
						try {
							var resolved = new URL(response.url);
							if (resolved.origin === window.location.origin) {
								if (targetUrl.hash) {
									resolved.hash = targetUrl.hash;
								}
								finalUrl = resolved.href;
							}
						} catch (err) {}
					}

					contentEl.innerHTML = nextContent.innerHTML;
					syncMeta(extractMetaUpdates(nextDoc));
					executeContentScripts(contentEl);

					if (pushState && finalUrl !== window.location.href) {
						window.history.pushState({ softNav: true }, "", finalUrl);
					}

					if (dialog && dialog.open && typeof dialog.close === "function") {
						dialog.close();
					}
					if (
						window.siteKeybindings &&
						typeof window.siteKeybindings.resetTransientState === "function"
					) {
						window.siteKeybindings.resetTransientState();
					}

					scrollAfterNavigation(targetUrl.hash, pushState);

					var finalParsed = new URL(finalUrl);
					syncMobileMenu(finalParsed.pathname);

					if (announcer && document.title) {
						announcer.textContent = "Navigated to " + document.title;
					}

					try {
						window.dispatchEvent(
							new CustomEvent("softnav:after", {
								detail: { url: finalUrl, title: document.title }
							})
						);
					} catch (err) {}

					return true;
				});
			})
			.catch(function (err) {
				if (reqId !== navRequestId || (err && err.name === "AbortError")) {
					return false;
				}
				fallbackNavigate(targetUrl.href);
				return false;
			});
	}

	document.addEventListener("click", function (event) {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		) {
			return;
		}
		var target = event.target;
		if (!target || typeof target.closest !== "function") {
			return;
		}
		var link = target.closest("a[href]");
		if (!link) {
			return;
		}
		var linkInfo = {
			href: link.getAttribute("href"),
			target: link.getAttribute("target") || "",
			download: link.hasAttribute("download"),
			noSoftNav: link.hasAttribute("data-no-soft-nav")
		};
		if (!shouldSoftNavigate(linkInfo, window.location.href)) {
			return;
		}
		event.preventDefault();
		navigateTo(link.href, { pushState: true });
	});

	document.addEventListener(
		"change",
		function (event) {
			var target = event.target;
			if (!target || !target.matches || !target.matches("select.mnav")) {
				return;
			}
			var val = target.value;
			if (!val || val === "undefined") {
				return;
			}
			if (!shouldSoftNavigate({ href: val }, window.location.href)) {
				return;
			}
			event.stopImmediatePropagation();
			navigateTo(val, { pushState: true });
		},
		true
	);

	window.addEventListener("popstate", function () {
		navigateTo(window.location.href, { pushState: false });
	});

	root.siteSoftNavigate = function (url) {
		return navigateTo(url, { pushState: true });
	};
})(typeof window !== "undefined" ? window : globalThis);
