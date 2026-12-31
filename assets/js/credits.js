(function () {
	var stage = document.getElementById("credits-stage");
	var controls = document.getElementById("credits-controls");
	var pauseBtn = document.getElementById("credits-pause");
	var viewToggleBtn = document.getElementById("credits-view-toggle");

	if (!stage || !controls || !pauseBtn || !viewToggleBtn) {
		return;
	}

	controls.hidden = false;

	pauseBtn.addEventListener("click", function () {
		var isPaused = stage.dataset.paused === "true";
		if (isPaused) {
			delete stage.dataset.paused;
			pauseBtn.textContent = "Pause";
		} else {
			stage.dataset.paused = "true";
			pauseBtn.textContent = "Resume";
		}
	});

	viewToggleBtn.addEventListener("click", function () {
		var isStatic = stage.dataset.view === "static";
		if (isStatic) {
			delete stage.dataset.view;
			viewToggleBtn.textContent = "Static view";
			pauseBtn.hidden = false;
		} else {
			stage.dataset.view = "static";
			viewToggleBtn.textContent = "Movie crawl";
			pauseBtn.hidden = true;
			delete stage.dataset.paused;
			pauseBtn.textContent = "Pause";
		}
	});
})();
