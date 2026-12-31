(function () {
	var STORAGE_KEY = "blogroll-prefs";
	var page = document.getElementById("blogroll-page");
	if (!page) return;

	var TOGGLES = [
		{ id: "opt-blurb", key: "showBlurb", offClass: "no-blurb" },
		{ id: "opt-source", key: "showSource", offClass: "no-source" },
		{ id: "opt-date", key: "showDate", offClass: "no-date" },
		{ id: "opt-author", key: "showAuthor", offClass: "no-author" },
		{ id: "opt-tags", key: "showTags", offClass: "no-tags" },
		{ id: "opt-compact", key: "compact", onClass: "is-compact" }
	];

	var filterSelect = document.getElementById("blogroll-filter");
	var resetBtn = document.getElementById("blogroll-reset");
	var statusEl = document.getElementById("blogroll-status");
	var items = Array.prototype.slice.call(page.querySelectorAll(".blogroll-item"));
	var supportsHas = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("selector(:has(*))");
	var totalFeeds = statusEl ? Number(statusEl.dataset.totalFeeds || 0) : 0;

	var defaults = {};
	var inputs = {};
	TOGGLES.forEach(function (cfg) {
		var el = document.getElementById(cfg.id);
		if (el) {
			inputs[cfg.key] = el;
			defaults[cfg.key] = el.checked;
		}
	});

	function readPrefs() {
		try {
			var raw = localStorage.getItem(STORAGE_KEY);
			if (!raw) return null;
			var parsed = JSON.parse(raw);
			return parsed && typeof parsed === "object" ? parsed : null;
		} catch (e) {
			return null;
		}
	}

	function savePrefs() {
		var payload = {
			filter: filterSelect ? filterSelect.value : ""
		};
		TOGGLES.forEach(function (cfg) {
			if (inputs[cfg.key]) {
				payload[cfg.key] = inputs[cfg.key].checked;
			}
		});
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
		} catch (e) {}
	}

	function syncFallbackClasses() {
		if (supportsHas) return;
		TOGGLES.forEach(function (cfg) {
			var el = inputs[cfg.key];
			if (!el) return;
			if (cfg.offClass) {
				page.classList.toggle(cfg.offClass, !el.checked);
			}
			if (cfg.onClass) {
				page.classList.toggle(cfg.onClass, el.checked);
			}
		});
	}

	function applyFilter() {
		var selected = filterSelect ? filterSelect.value : "";
		var visibleCount = 0;

		items.forEach(function (item) {
			var match = selected === "" || item.dataset.source === selected;
			item.hidden = !match;
			if (match) visibleCount += 1;
		});

		if (statusEl) {
			if (items.length === 0) {
				statusEl.textContent = "No feed items cached yet.";
			} else if (selected === "") {
				statusEl.textContent =
					"Showing " + visibleCount + " external " + (visibleCount === 1 ? "post" : "posts") +
					" from " + totalFeeds + " " + (totalFeeds === 1 ? "feed" : "feeds") + ".";
			} else {
				var selectedLabel = filterSelect.options[filterSelect.selectedIndex]
					? filterSelect.options[filterSelect.selectedIndex].text
					: selected;
				statusEl.textContent =
					"Showing " + visibleCount + " external " + (visibleCount === 1 ? "post" : "posts") +
					" from " + selectedLabel + ".";
			}
		}
	}

	function applyPrefs(prefs) {
		if (!prefs) return;
		TOGGLES.forEach(function (cfg) {
			if (inputs[cfg.key] && typeof prefs[cfg.key] === "boolean") {
				inputs[cfg.key].checked = prefs[cfg.key];
			}
		});
		if (filterSelect && typeof prefs.filter === "string") {
			var exists = Array.prototype.some.call(filterSelect.options, function (opt) {
				return opt.value === prefs.filter;
			});
			filterSelect.value = exists ? prefs.filter : "";
		}
	}

	applyPrefs(readPrefs());
	syncFallbackClasses();
	applyFilter();

	TOGGLES.forEach(function (cfg) {
		var el = inputs[cfg.key];
		if (!el) return;
		el.addEventListener("change", function () {
			syncFallbackClasses();
			savePrefs();
		});
	});

	if (filterSelect) {
		filterSelect.addEventListener("change", function () {
			applyFilter();
			savePrefs();
		});
	}

	if (resetBtn) {
		resetBtn.addEventListener("click", function () {
			TOGGLES.forEach(function (cfg) {
				if (inputs[cfg.key]) {
					inputs[cfg.key].checked = defaults[cfg.key];
				}
			});
			if (filterSelect) {
				filterSelect.value = "";
			}
			try {
				localStorage.removeItem(STORAGE_KEY);
			} catch (e) {}
			syncFallbackClasses();
			applyFilter();
		});
	}
})();
