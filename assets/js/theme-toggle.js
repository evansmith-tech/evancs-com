(function () {
	var STORAGE_KEY = "color-scheme";
	var THEMES = ["light", "dark", "disco"];
	var meta = document.querySelector('meta[name="color-scheme"]');
	var button = document.getElementById("theme-toggle");

	function normalizeTheme(value) {
		return value === "dark" || value === "disco" ? value : "light";
	}

	function getCurrentTheme() {
		return normalizeTheme(document.documentElement.dataset.theme);
	}

	function getStoredTheme() {
		try {
			return normalizeTheme(localStorage.getItem(STORAGE_KEY));
		} catch (e) {
			return "light";
		}
	}

	function applyTheme(theme, userInitiated) {
		var next = normalizeTheme(theme);

		if (meta) {
			meta.content = next === "light" ? "light" : "dark";
		}

		if (next === "light") {
			delete document.documentElement.dataset.theme;
		} else {
			document.documentElement.dataset.theme = next;
		}

		window.dispatchEvent(new CustomEvent("themechange", {
			detail: {
				theme: next,
				userInitiated: Boolean(userInitiated)
			}
		}));
	}

	function setSiteTheme(theme, userInitiated) {
		var next = normalizeTheme(theme);

		try {
			if (next === "light") {
				localStorage.removeItem(STORAGE_KEY);
			} else {
				localStorage.setItem(STORAGE_KEY, next);
			}
		} catch (e) {}

		applyTheme(next, userInitiated);
	}

	window.setSiteTheme = setSiteTheme;

	if (button) {
		button.addEventListener("click", function () {
			var currentIndex = THEMES.indexOf(getCurrentTheme());
			var nextTheme = THEMES[(currentIndex + 1) % THEMES.length];
			setSiteTheme(nextTheme, true);
		});
	}

	window.addEventListener("storage", function (event) {
		if (event.key === STORAGE_KEY || event.key === null) {
			applyTheme(getStoredTheme(), false);
		}
	});
})();
