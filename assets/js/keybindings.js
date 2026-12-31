(function (root) {
	var STORAGE_KEY = "keyboard-shortcuts";
	var CHORD_TIMEOUT_MS = 600;
	var TAP_SCROLL_PX = 80;
	var HOLD_DELAY_MS = 140;
	var HOLD_SPEED_PX_PER_SEC = 600;

	function isEditableTarget(target) {
		if (!target) {
			return false;
		}
		var tag = target.tagName ? String(target.tagName).toUpperCase() : "";
		if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
			return true;
		}
		if (target.isContentEditable) {
			return true;
		}
		if (typeof target.closest === "function") {
			if (target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']")) {
				return true;
			}
		}
		return false;
	}

	function isInteractiveControl(target) {
		if (!target) {
			return false;
		}
		var tag = target.tagName ? String(target.tagName).toUpperCase() : "";
		if (tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "SUMMARY") {
			return true;
		}
		if (typeof target.closest === "function") {
			if (target.closest("button, a, input, select, textarea, summary, [role='button']")) {
				return true;
			}
		}
		return false;
	}

	function createKeybindingsController(options) {
		var opts = options || {};
		var actions = opts.actions || {};
		var isDiscoMode = typeof opts.isDiscoMode === "function" ? opts.isDiscoMode : function () { return false; };
		var isDialogOpen = typeof opts.isDialogOpen === "function" ? opts.isDialogOpen : function () { return false; };
		var isReducedMotion = typeof opts.isReducedMotion === "function" ? opts.isReducedMotion : function () { return false; };
		var onEnabledChange = typeof opts.onEnabledChange === "function" ? opts.onEnabledChange : function () {};
		var nowFn = typeof opts.nowFn === "function" ? opts.nowFn : Date.now;
		var setTimeoutFn = typeof opts.setTimeoutFn === "function" ? opts.setTimeoutFn : setTimeout;
		var clearTimeoutFn = typeof opts.clearTimeoutFn === "function" ? opts.clearTimeoutFn : clearTimeout;
		var rafFn = typeof opts.rafFn === "function" ? opts.rafFn : function () { return null; };
		var cancelRafFn = typeof opts.cancelRafFn === "function" ? opts.cancelRafFn : function () {};
		var storage = opts.storage || null;

		var enabled = true;
		if (storage && typeof storage.getItem === "function") {
			try {
				if (storage.getItem(STORAGE_KEY) === "disabled") {
					enabled = false;
				}
			} catch (e) {}
		} else if (typeof opts.initialEnabled === "boolean") {
			enabled = opts.initialEnabled;
		}

		var pendingChord = null;
		var chordTimerId = null;
		var heldScrollCodes = new Set();
		var holdStartTimes = new Map();
		var rafId = null;
		var lastFrameTime = null;

		function clearChord() {
			pendingChord = null;
			if (chordTimerId !== null) {
				clearTimeoutFn(chordTimerId);
				chordTimerId = null;
			}
		}

		function startChord(key) {
			clearChord();
			pendingChord = key;
			chordTimerId = setTimeoutFn(function () {
				pendingChord = null;
				chordTimerId = null;
			}, CHORD_TIMEOUT_MS);
		}

		function stopScrollLoop() {
			if (rafId !== null) {
				cancelRafFn(rafId);
				rafId = null;
			}
			lastFrameTime = null;
		}

		function stepScrollLoop(timestamp) {
			if (!enabled || heldScrollCodes.size === 0 || isReducedMotion()) {
				stopScrollLoop();
				return;
			}

			var now = typeof timestamp === "number" ? timestamp : nowFn();
			if (lastFrameTime === null) {
				lastFrameTime = now;
			}
			var dt = Math.min(50, Math.max(0, now - lastFrameTime));
			lastFrameTime = now;

			var direction = 0;
			if (heldScrollCodes.has("KeyJ")) {
				var jStarted = holdStartTimes.get("KeyJ");
				if (typeof jStarted === "number" && nowFn() - jStarted >= HOLD_DELAY_MS) {
					direction += 1;
				}
			}
			if (heldScrollCodes.has("KeyK")) {
				var kStarted = holdStartTimes.get("KeyK");
				if (typeof kStarted === "number" && nowFn() - kStarted >= HOLD_DELAY_MS) {
					direction -= 1;
				}
			}

			if (direction !== 0 && dt > 0 && typeof actions.scrollBy === "function") {
				actions.scrollBy(direction * (HOLD_SPEED_PX_PER_SEC * (dt / 1000)));
			}

			rafId = rafFn(stepScrollLoop);
		}

		function ensureScrollLoop() {
			if (rafId === null && heldScrollCodes.size > 0 && !isReducedMotion()) {
				lastFrameTime = null;
				rafId = rafFn(stepScrollLoop);
			}
		}

		function clearHeldKeys() {
			heldScrollCodes.clear();
			holdStartTimes.clear();
			stopScrollLoop();
		}

		function resetTransientState() {
			clearChord();
			clearHeldKeys();
		}

		function setEnabled(nextEnabled, userInitiated) {
			enabled = Boolean(nextEnabled);
			if (!enabled) {
				resetTransientState();
			}
			if (storage) {
				try {
					if (enabled && typeof storage.removeItem === "function") {
						storage.removeItem(STORAGE_KEY);
					} else if (!enabled && typeof storage.setItem === "function") {
						storage.setItem(STORAGE_KEY, "disabled");
					}
				} catch (e) {}
			}
			onEnabledChange(enabled, Boolean(userInitiated));
		}

		function syncFromStorage() {
			var next = true;
			if (storage && typeof storage.getItem === "function") {
				try {
					if (storage.getItem(STORAGE_KEY) === "disabled") {
						next = false;
					}
				} catch (e) {}
			}
			enabled = next;
			if (!enabled) {
				resetTransientState();
			}
			onEnabledChange(enabled, false);
		}

		function handleKeydown(event) {
			if (!enabled || !event) {
				return false;
			}
			if (event.ctrlKey || event.metaKey || event.altKey) {
				return false;
			}
			if (isEditableTarget(event.target)) {
				return false;
			}

			var key = event.key;
			var code = event.code;

			if (pendingChord === "g") {
				clearChord();
				if (key === "g") {
					if (typeof actions.scrollTop === "function") {
						actions.scrollTop();
					}
					return true;
				}
				if (key === "h") {
					if (typeof actions.goHome === "function") {
						actions.goHome();
					}
					return true;
				}
			}

			if (key === "?") {
				if (typeof event.preventDefault === "function") {
					event.preventDefault();
				}
				if (typeof actions.toggleHelp === "function") {
					actions.toggleHelp();
				}
				return true;
			}

			if (isDialogOpen()) {
				return false;
			}

			if (key === "j" && !event.shiftKey) {
				if (!event.repeat) {
					if (typeof actions.scrollBy === "function") {
						actions.scrollBy(TAP_SCROLL_PX);
					}
					if (code) {
						heldScrollCodes.add(code);
						holdStartTimes.set(code, nowFn());
						ensureScrollLoop();
					}
				} else if (isReducedMotion()) {
					if (typeof actions.scrollBy === "function") {
						actions.scrollBy(TAP_SCROLL_PX);
					}
				}
				return true;
			}

			if (key === "k" && !event.shiftKey) {
				if (!event.repeat) {
					if (typeof actions.scrollBy === "function") {
						actions.scrollBy(-TAP_SCROLL_PX);
					}
					if (code) {
						heldScrollCodes.add(code);
						holdStartTimes.set(code, nowFn());
						ensureScrollLoop();
					}
				} else if (isReducedMotion()) {
					if (typeof actions.scrollBy === "function") {
						actions.scrollBy(-TAP_SCROLL_PX);
					}
				}
				return true;
			}

			if (key === "d" && !event.shiftKey) {
				if (typeof actions.scrollHalfPage === "function") {
					actions.scrollHalfPage(1);
				}
				return true;
			}

			if (key === "u" && !event.shiftKey) {
				if (typeof actions.scrollHalfPage === "function") {
					actions.scrollHalfPage(-1);
				}
				return true;
			}

			if (key === "g" && !event.shiftKey) {
				startChord("g");
				return true;
			}

			if (key === "G") {
				if (typeof actions.scrollBottom === "function") {
					actions.scrollBottom();
				}
				return true;
			}

			if (key === "H") {
				if (typeof actions.historyBack === "function") {
					actions.historyBack();
				}
				return true;
			}

			if (key === "L") {
				if (typeof actions.historyForward === "function") {
					actions.historyForward();
				}
				return true;
			}

			if (key >= "1" && key <= "5") {
				if (typeof actions.openNavIndex === "function") {
					actions.openNavIndex(parseInt(key, 10) - 1);
				}
				return true;
			}

			if (key === "t" && !event.shiftKey) {
				if (typeof actions.cycleTheme === "function") {
					actions.cycleTheme();
				}
				return true;
			}

			if (isDiscoMode()) {
				if (key === "m") {
					if (typeof actions.togglePlay === "function") {
						actions.togglePlay();
					}
					return true;
				}
				if (key === " ") {
					if (isInteractiveControl(event.target)) {
						return false;
					}
					if (typeof event.preventDefault === "function") {
						event.preventDefault();
					}
					if (typeof actions.togglePlay === "function") {
						actions.togglePlay();
					}
					return true;
				}
				if (key === "n" || key === "]") {
					if (typeof actions.nextStation === "function") {
						actions.nextStation();
					} else if (typeof actions.nextTrack === "function") {
						actions.nextTrack();
					}
					return true;
				}
				if (key === "p" || key === "[") {
					if (typeof actions.prevStation === "function") {
						actions.prevStation();
					} else if (typeof actions.prevTrack === "function") {
						actions.prevTrack();
					}
					return true;
				}
				if (key === "Escape") {
					if (typeof actions.exitDisco === "function") {
						actions.exitDisco();
					}
					return true;
				}
			}

			return false;
		}

		function handleKeyup(event) {
			if (!event || !event.code) {
				return;
			}
			heldScrollCodes.delete(event.code);
			holdStartTimes.delete(event.code);
			if (heldScrollCodes.size === 0) {
				stopScrollLoop();
			}
		}

		return {
			handleKeydown: handleKeydown,
			handleKeyup: handleKeyup,
			resetTransientState: resetTransientState,
			setEnabled: setEnabled,
			toggleEnabled: function (userInitiated) { setEnabled(!enabled, userInitiated); },
			isEnabled: function () { return enabled; },
			getHeldCodes: function () { return Array.from(heldScrollCodes); },
			getPendingChord: function () { return pendingChord; },
			syncFromStorage: syncFromStorage
		};
	}

	var exportsObj = {
		STORAGE_KEY: STORAGE_KEY,
		CHORD_TIMEOUT_MS: CHORD_TIMEOUT_MS,
		isEditableTarget: isEditableTarget,
		isInteractiveControl: isInteractiveControl,
		createKeybindingsController: createKeybindingsController
	};

	if (typeof module !== "undefined" && module.exports) {
		module.exports = exportsObj;
	}

	if (typeof document === "undefined") {
		return;
	}

	var a11yToggle = document.getElementById("shortcuts-a11y-toggle");
	var announcer = document.getElementById("a11y-announcer");
	var dialog = document.getElementById("shortcuts-dialog");
	var enabledCheckbox = document.getElementById("shortcuts-enabled-checkbox");
	var reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

	function syncToggleUI(isEnabled, userInitiated) {
		if (a11yToggle) {
			a11yToggle.textContent = isEnabled
				? "Disable keyboard shortcuts"
				: "Enable keyboard shortcuts";
		}
		if (enabledCheckbox) {
			enabledCheckbox.checked = isEnabled;
		}
		if (userInitiated && announcer) {
			announcer.textContent = isEnabled
				? "Single-key keyboard shortcuts enabled"
				: "Single-key keyboard shortcuts disabled";
		}
	}

	var THEMES = ["light", "dark", "disco"];

	var controller = createKeybindingsController({
		storage: typeof localStorage !== "undefined" ? localStorage : null,
		isDiscoMode: function () {
			return document.documentElement.dataset.theme === "disco";
		},
		isDialogOpen: function () {
			return Boolean(dialog && dialog.open);
		},
		isReducedMotion: function () {
			return reducedMotionQuery.matches;
		},
		rafFn: function (cb) {
			return window.requestAnimationFrame(cb);
		},
		cancelRafFn: function (id) {
			window.cancelAnimationFrame(id);
		},
		onEnabledChange: syncToggleUI,
		actions: {
			scrollBy: function (deltaY) {
				window.scrollBy({ top: deltaY, left: 0, behavior: "instant" });
			},
			scrollHalfPage: function (direction) {
				var step = Math.round(window.innerHeight * 0.5) * direction;
				window.scrollBy({
					top: step,
					left: 0,
					behavior: reducedMotionQuery.matches ? "instant" : "smooth"
				});
			},
			scrollTop: function () {
				window.scrollTo({
					top: 0,
					left: 0,
					behavior: reducedMotionQuery.matches ? "instant" : "smooth"
				});
			},
			scrollBottom: function () {
				window.scrollTo({
					top: document.documentElement.scrollHeight,
					left: 0,
					behavior: reducedMotionQuery.matches ? "instant" : "smooth"
				});
			},
			goHome: function () {
				if (typeof window.siteSoftNavigate === "function") {
					window.siteSoftNavigate("/");
				} else {
					window.location.href = "/";
				}
			},
			historyBack: function () {
				window.history.back();
			},
			historyForward: function () {
				window.history.forward();
			},
			openNavIndex: function (index) {
				var links = document.querySelectorAll("#sidebar nav a");
				if (links[index]) {
					links[index].click();
				}
			},
			cycleTheme: function () {
				if (typeof window.setSiteTheme === "function") {
					var current = document.documentElement.dataset.theme || "light";
					var idx = THEMES.indexOf(current);
					var next = THEMES[(idx + 1) % THEMES.length];
					window.setSiteTheme(next, true);
				} else {
					var btn = document.getElementById("theme-toggle");
					if (btn) {
						btn.click();
					}
				}
			},
			togglePlay: function () {
				if (window.discoPlayer && typeof window.discoPlayer.togglePlay === "function") {
					window.discoPlayer.togglePlay();
				}
			},
			nextStation: function () {
				if (window.discoPlayer && typeof window.discoPlayer.nextStation === "function") {
					window.discoPlayer.nextStation();
				}
			},
			prevStation: function () {
				if (window.discoPlayer && typeof window.discoPlayer.prevStation === "function") {
					window.discoPlayer.prevStation();
				}
			},
			exitDisco: function () {
				if (typeof window.setSiteTheme === "function") {
					window.setSiteTheme("light", true);
				}
			},
			toggleHelp: function () {
				if (!dialog) {
					return;
				}
				if (dialog.open) {
					dialog.close();
				} else if (typeof dialog.showModal === "function") {
					dialog.showModal();
				}
			}
		}
	});

	syncToggleUI(controller.isEnabled(), false);

	if (a11yToggle) {
		a11yToggle.addEventListener("click", function () {
			controller.toggleEnabled(true);
		});
	}

	if (enabledCheckbox) {
		enabledCheckbox.addEventListener("change", function () {
			controller.setEnabled(enabledCheckbox.checked, true);
		});
	}

	if (dialog && !("closedBy" in HTMLDialogElement.prototype)) {
		var outside = function (e) {
			var r = dialog.getBoundingClientRect();
			return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
		};
		var pressedOutside = false;
		dialog.addEventListener("pointerdown", function (e) {
			pressedOutside = outside(e);
		});
		dialog.addEventListener("pointerup", function (e) {
			if (pressedOutside && outside(e)) {
				dialog.close();
			}
		});
	}

	window.addEventListener("keydown", function (event) {
		controller.handleKeydown(event);
	});

	window.addEventListener("keyup", function (event) {
		controller.handleKeyup(event);
	});

	window.addEventListener("blur", function () {
		controller.resetTransientState();
	});

	document.addEventListener("visibilitychange", function () {
		if (document.hidden) {
			controller.resetTransientState();
		}
	});

	window.addEventListener("storage", function (event) {
		if (event.key === STORAGE_KEY || event.key === null) {
			controller.syncFromStorage();
		}
	});

	root.siteKeybindings = controller;
})(typeof window !== "undefined" ? window : globalThis);
