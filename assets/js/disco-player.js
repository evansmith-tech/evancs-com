(function (root) {
	var AUTO_ADVANCE_MS = 120000;
	var PLAYER_STORAGE_KEY = "disco-player-state";

	var RADIO_BROWSER_SERVERS = [
		"https://de1.api.radio-browser.info",
		"https://fi1.api.radio-browser.info"
	];
	var HLS_JS_CDN_URL = "https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js";

	// Radio station roster. Stations include Radio Browser UUIDs so the player
	// can register clicks and resolve fresh stream URLs via the API if needed.
	// The player defaults to index 0 and keeps the built-in Web Audio synth songs
	// as a "Synth Disco FM" station in the skipper.
	var DEFAULT_STATIONS = [
		{
			id: "pulse-102-7-fm",
			type: "stream",
			title: "Pulse 102.7 FM (The Hits)",
			subtitle: "The Hits",
			stationUuid: "2b01f54c-3e79-4bda-b1f5-eb7563f81362",
			streamUrl: "https://a10.asurahosting.com:7100/radio.mp3"
		},
		{
			id: "megaton-cafe-radio",
			type: "stream",
			title: "MEGATON CAFE RADIO",
			subtitle: "Retro & Vintage Radio",
			stationUuid: "5d6cfbe8-d086-472e-a92e-3338284671c4",
			streamUrl: "http://us2.internet-radio.com:8443/stream"
		},
		{
			id: "1940s-radio-pumpkin-fm",
			type: "stream",
			title: "1940s Radio HS - Pumpkin FM",
			subtitle: "1940s Radio",
			stationUuid: "dbb7ac2b-cda4-42ef-9e7a-18c62dade3f6",
			streamUrl: "https://cast2.asurahosting.com/proxy/1940sradio/stream"
		},
		{
			id: "pal-nostalji",
			type: "stream",
			title: "Pal Nostalji",
			subtitle: "Nostalgia Radio",
			stationUuid: "1f5379f5-4c5e-4de8-8939-3f8e80383989",
			streamUrl: "https://moondigitalmaster.radyotvonline.net/palnostalji/playlist.m3u8"
		},
		{
			id: "synth-disco-fm",
			type: "synth",
			title: "Synth Disco FM",
			subtitle: "Built-in Synth Radio"
		}
	];

	function isHlsStreamUrl(url) {
		return typeof url === "string" && /\.m3u8(\?.*)?$/i.test(url.trim());
	}

	function cloneDefaultStations() {
		return DEFAULT_STATIONS.map(function (station) {
			return {
				id: station.id,
				type: station.type,
				title: station.title,
				subtitle: station.subtitle || "",
				stationUuid: station.type === "stream" ? (station.stationUuid || "") : "",
				streamUrl: station.type === "stream" ? (station.streamUrl || "") : ""
			};
		});
	}

	function normalizeStations(list) {
		if (!Array.isArray(list)) {
			return cloneDefaultStations();
		}
		var result = [];
		for (var i = 0; i < list.length; i++) {
			var entry = list[i];
			if (!entry || typeof entry !== "object") {
				continue;
			}
			var type = entry.type === "stream" || entry.type === "synth" ? entry.type : null;
			var title = typeof entry.title === "string" ? entry.title.trim() : "";
			if (!type || !title) {
				continue;
			}
			result.push({
				id: typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : "station-" + i,
				type: type,
				title: title,
				subtitle: typeof entry.subtitle === "string" ? entry.subtitle.trim() : "",
				stationUuid: type === "stream" && typeof entry.stationUuid === "string" ? entry.stationUuid.trim() : "",
				streamUrl: type === "stream" && typeof entry.streamUrl === "string" ? entry.streamUrl.trim() : ""
			});
		}
		return result.length > 0 ? result : cloneDefaultStations();
	}

	function resolveStationIndex(currentIndex, delta, count) {
		if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) {
			return 0;
		}
		var total = Math.floor(count);
		var cur = typeof currentIndex === "number" && Number.isFinite(currentIndex) ? Math.floor(currentIndex) : 0;
		var step = typeof delta === "number" && Number.isFinite(delta) ? Math.floor(delta) : 0;
		return ((cur + step) % total + total) % total;
	}

	function parseVolumeValue(raw, fallback) {
		var fb = typeof fallback === "number" && Number.isFinite(fallback) ? fallback : 0.35;
		var parsed = parseFloat(raw);
		if (!Number.isFinite(parsed)) {
			return fb;
		}
		return Math.min(1, Math.max(0, parsed));
	}

	function calculateSliderValue(clientX, rect, min, max, step) {
		var minVal = typeof min === "number" && Number.isFinite(min) ? min : 0;
		var maxVal = typeof max === "number" && Number.isFinite(max) ? max : 1;
		var stepVal = typeof step === "number" && Number.isFinite(step) && step > 0 ? step : 0.01;

		if (!rect || !Number.isFinite(rect.width) || rect.width <= 0) {
			return minVal;
		}

		var ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
		var raw = minVal + ratio * (maxVal - minVal);
		var snapped = Math.round((raw - minVal) / stepVal) * stepVal + minVal;
		var rounded = Number(snapped.toFixed(6));
		return Math.min(maxVal, Math.max(minVal, rounded));
	}

	function createTrackTimer(options) {
		var opts = options || {};
		var autoAdvanceMs =
			typeof opts.autoAdvanceMs === "number" && opts.autoAdvanceMs > 0
				? opts.autoAdvanceMs
				: AUTO_ADVANCE_MS;
		var onAdvance = typeof opts.onAdvance === "function" ? opts.onAdvance : function () {};
		var nowFn = typeof opts.nowFn === "function" ? opts.nowFn : Date.now;
		var setTimeoutFn = typeof opts.setTimeoutFn === "function" ? opts.setTimeoutFn : setTimeout;
		var clearTimeoutFn =
			typeof opts.clearTimeoutFn === "function" ? opts.clearTimeoutFn : clearTimeout;

		var remainingMs = autoAdvanceMs;
		var startedAt = null;
		var timerId = null;

		function clearExisting() {
			if (timerId !== null) {
				clearTimeoutFn(timerId);
				timerId = null;
			}
		}

		function start() {
			clearExisting();
			startedAt = nowFn();
			timerId = setTimeoutFn(function () {
				timerId = null;
				startedAt = null;
				remainingMs = autoAdvanceMs;
				onAdvance();
			}, remainingMs);
		}

		function pause() {
			if (startedAt !== null) {
				var elapsed = Math.max(0, nowFn() - startedAt);
				remainingMs = Math.max(1000, remainingMs - elapsed);
				startedAt = null;
			}
			clearExisting();
		}

		function reset() {
			clearExisting();
			startedAt = null;
			remainingMs = autoAdvanceMs;
		}

		function resetAndStart() {
			reset();
			start();
		}

		function getRemainingMs() {
			if (startedAt !== null) {
				var elapsed = Math.max(0, nowFn() - startedAt);
				return Math.max(0, remainingMs - elapsed);
			}
			return remainingMs;
		}

		return {
			start: start,
			pause: pause,
			reset: reset,
			resetAndStart: resetAndStart,
			getRemainingMs: getRemainingMs
		};
	}

	function parseSavedPlayerState(raw, stationsList) {
		if (!raw || typeof raw !== "string") {
			return null;
		}
		var parsed;
		try {
			parsed = JSON.parse(raw);
		} catch (err) {
			return null;
		}
		if (!parsed || typeof parsed !== "object") {
			return null;
		}
		var list = Array.isArray(stationsList) ? stationsList : DEFAULT_STATIONS;
		var stationIndex = 0;
		var stationId = typeof parsed.stationId === "string" ? parsed.stationId.trim() : "";
		if (stationId) {
			for (var i = 0; i < list.length; i++) {
				if (list[i] && list[i].id === stationId) {
					stationIndex = i;
					break;
				}
			}
		}
		var resolvedId = list[stationIndex] ? list[stationIndex].id : "";
		var volume = parseVolumeValue(parsed.volume, 0.35);
		var lastNonZeroVolume = parseVolumeValue(parsed.lastNonZeroVolume, 0.35);
		if (lastNonZeroVolume <= 0) {
			lastNonZeroVolume = 0.35;
		}
		var isMuted = Boolean(parsed.isMuted) || volume === 0;
		return {
			stationIndex: stationIndex,
			stationId: resolvedId,
			volume: isMuted ? 0 : volume,
			lastNonZeroVolume: lastNonZeroVolume,
			isMuted: isMuted
		};
	}

	var exportsObj = {
		AUTO_ADVANCE_MS: AUTO_ADVANCE_MS,
		PLAYER_STORAGE_KEY: PLAYER_STORAGE_KEY,
		RADIO_BROWSER_SERVERS: RADIO_BROWSER_SERVERS,
		DEFAULT_STATIONS: DEFAULT_STATIONS,
		isHlsStreamUrl: isHlsStreamUrl,
		normalizeStations: normalizeStations,
		resolveStationIndex: resolveStationIndex,
		parseSavedPlayerState: parseSavedPlayerState,
		parseVolumeValue: parseVolumeValue,
		calculateSliderValue: calculateSliderValue,
		createTrackTimer: createTrackTimer
	};

	if (typeof module !== "undefined" && module.exports) {
		module.exports = exportsObj;
	}

	if (typeof document === "undefined") {
		return;
	}

	var player = document.getElementById("disco-player");
	var titleEl = document.getElementById("disco-track-title");
	var statusEl = document.getElementById("disco-track-status");
	var playBtn = document.getElementById("disco-play");
	var prevBtn = document.getElementById("disco-prev");
	var nextBtn = document.getElementById("disco-next");
	var exitBtn = document.getElementById("disco-exit");
	var muteBtn = document.getElementById("disco-mute");
	var volumeInput = document.getElementById("disco-volume");
	var bars = player ? player.querySelectorAll(".disco-viz-bar") : [];

	if (!player || !playBtn || !prevBtn || !nextBtn || !exitBtn || !volumeInput) {
		return;
	}

	var SYNTH_TRACKS = [
		{
			title: "Piña Colada Nights",
			bpm: 118,
			chords: [
				{ bass: 45, notes: [57, 60, 64, 67], arp: [72, 76, 79, 76] }, // Am7
				{ bass: 38, notes: [57, 60, 62, 65], arp: [74, 77, 81, 77] }, // Dm7
				{ bass: 43, notes: [55, 59, 62, 65], arp: [71, 74, 77, 74] }, // G7
				{ bass: 36, notes: [55, 59, 60, 64], arp: [72, 76, 79, 83] }  // Cmaj7
			],
			bassPattern: [0, -1, 12, -1, 0, -1, 12, 7, 0, -1, 12, -1, 0, 7, 12, 10],
			stabSteps: [0, 6, 10, 14]
		},
		{
			title: "Mirrorball Boogie",
			bpm: 122,
			chords: [
				{ bass: 40, notes: [55, 59, 62, 64], arp: [71, 74, 76, 79] }, // Em7
				{ bass: 45, notes: [55, 57, 61, 64], arp: [73, 76, 79, 76] }, // A7
				{ bass: 36, notes: [55, 59, 60, 64], arp: [72, 76, 79, 76] }, // Cmaj7
				{ bass: 35, notes: [54, 57, 59, 63], arp: [71, 75, 78, 81] }  // B7
			],
			bassPattern: [0, 12, 0, 12, -1, 12, 7, -1, 0, 12, 0, 12, 5, 7, 10, 12],
			stabSteps: [0, 3, 6, 10, 12]
		},
		{
			title: "Midnight Velvet",
			bpm: 112,
			chords: [
				{ bass: 41, notes: [57, 60, 64, 65], arp: [72, 76, 77, 81] }, // Fmaj7
				{ bass: 40, notes: [55, 59, 62, 64], arp: [71, 74, 76, 79] }, // Em7
				{ bass: 38, notes: [57, 60, 62, 65], arp: [69, 72, 74, 77] }, // Dm7
				{ bass: 36, notes: [55, 59, 60, 64], arp: [67, 71, 72, 76] }  // Cmaj7
			],
			bassPattern: [0, -1, -1, 12, 0, -1, 7, -1, 0, -1, 12, -1, 0, -1, 12, 7],
			stabSteps: [0, 6, 12]
		}
	];

	var RESTING_BARS = [0.16, 0.24, 0.18, 0.3, 0.22, 0.28, 0.16, 0.2];
	var reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

	var stations = normalizeStations(DEFAULT_STATIONS);
	var currentStationIndex = 0;
	var currentSynthTrackIndex = 0;
	var shouldAutoPlayOnSwitch = false;
	var streamAudio = null;
	var streamRequestId = 0;
	var activeStreamReqId = -1;
	var streamAllowUuidFallback = false;
	var hlsInstance = null;
	var hlsLoadPromise = null;
	var clickedStationUuids = Object.create(null);
	var isPlaying = false;
	var isDraggingVolume = false;
	var isMuted = false;
	var lastNonZeroVolume = 0.35;
	var isPlayerInitialized = false;
	var audioCtx = null;
	var masterGain = null;
	var compressor = null;
	var analyser = null;
	var noiseBuffer = null;
	var freqData = null;

	var schedulerId = null;
	var vizRafId = null;
	var nextNoteTime = 0;
	var currentStep = 0;
	var barIndex = 0;
	var LOOKAHEAD_SEC = 0.1;
	var SCHEDULE_MS = 25;

	function getCurrentStation() {
		return stations[currentStationIndex] || stations[0];
	}

	var trackTimer = createTrackTimer({
		autoAdvanceMs: AUTO_ADVANCE_MS,
		onAdvance: function () {
			if (isPlaying && getCurrentStation().type === "synth") {
				advanceSynthTrack(1);
			}
		}
	});

	function midiToFreq(midi) {
		return 440 * Math.pow(2, (midi - 69) / 12);
	}

	function setRestingBars() {
		for (var i = 0; i < bars.length; i++) {
			var scale = RESTING_BARS[i % RESTING_BARS.length];
			bars[i].style.transform = "scaleY(" + scale + ")";
		}
	}

	function updateMuteUI() {
		if (!muteBtn) {
			return;
		}
		muteBtn.textContent = isMuted ? "🔇" : "🔊";
		muteBtn.setAttribute("aria-label", isMuted ? "Unmute" : "Mute");
		muteBtn.setAttribute("aria-pressed", isMuted ? "true" : "false");
	}

	function savePlayerState() {
		if (!isPlayerInitialized || typeof localStorage === "undefined") {
			return;
		}
		var station = getCurrentStation();
		var payload = {
			stationId: station ? station.id : "",
			volume: parseVolumeValue(volumeInput.value, 0.35),
			isMuted: isMuted,
			lastNonZeroVolume: lastNonZeroVolume > 0 ? lastNonZeroVolume : 0.35
		};
		try {
			localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(payload));
		} catch (err) {}
	}

	function applyVolume(value) {
		var clamped = parseVolumeValue(value, 0.35);
		var pct = Math.round(clamped * 100) + "%";
		volumeInput.value = String(clamped);
		volumeInput.style.setProperty("--volume-pct", pct);
		volumeInput.setAttribute("aria-valuetext", pct);
		if (clamped > 0) {
			lastNonZeroVolume = clamped;
			isMuted = false;
		} else {
			isMuted = true;
		}
		updateMuteUI();
		if (streamAudio) {
			streamAudio.volume = clamped;
			streamAudio.muted = clamped === 0;
		}
		if (audioCtx && masterGain && isPlaying) {
			masterGain.gain.setTargetAtTime(clamped, audioCtx.currentTime, 0.02);
		}
		savePlayerState();
		return clamped;
	}

	function toggleMute() {
		if (isMuted || parseVolumeValue(volumeInput.value, 0.35) === 0) {
			applyVolume(lastNonZeroVolume > 0 ? lastNonZeroVolume : 0.35);
		} else {
			lastNonZeroVolume = parseVolumeValue(volumeInput.value, 0.35);
			applyVolume(0);
		}
	}

	function updateVolumeFromClientX(clientX) {
		var rect = volumeInput.getBoundingClientRect();
		var min = parseVolumeValue(volumeInput.min, 0);
		var max = parseVolumeValue(volumeInput.max, 1);
		var step = parseFloat(volumeInput.step);
		var nextValue = calculateSliderValue(clientX, rect, min, max, Number.isFinite(step) ? step : 0.01);
		applyVolume(nextValue);
	}

	function updateTrackUI(statusText) {
		var station = getCurrentStation();
		if (titleEl) {
			titleEl.textContent = station.title;
		}
		if (statusEl) {
			if (statusText) {
				statusEl.textContent = statusText;
			} else if (station.type === "synth") {
				var synthTrack = SYNTH_TRACKS[currentSynthTrackIndex];
				statusEl.textContent = (isPlaying ? "Playing · " : "Paused · ") + synthTrack.title;
			} else if (!station.streamUrl && !station.stationUuid) {
				statusEl.textContent = "Stream URL not set";
			} else if (isPlaying) {
				statusEl.textContent = "Live · " + (station.subtitle || "Club Radio");
			} else {
				statusEl.textContent = "Paused · " + (station.subtitle || "Club Radio");
			}
		}
		playBtn.textContent = isPlaying ? "❚❚" : "▶";
		playBtn.setAttribute("aria-label", isPlaying ? "Pause music" : "Play music");
		player.setAttribute("data-playing", isPlaying ? "true" : "false");
		player.setAttribute("data-station-type", station.type);
	}

	function ensureAudioGraph() {
		var AudioContextClass = window.AudioContext || window.webkitAudioContext;
		if (!AudioContextClass) {
			return false;
		}
		if (!audioCtx) {
			audioCtx = new AudioContextClass();
			masterGain = audioCtx.createGain();
			masterGain.gain.value = parseVolumeValue(volumeInput.value, 0.35);

			compressor = audioCtx.createDynamicsCompressor();
			compressor.threshold.value = -14;
			compressor.knee.value = 18;
			compressor.ratio.value = 4;
			compressor.attack.value = 0.005;
			compressor.release.value = 0.12;

			analyser = audioCtx.createAnalyser();
			analyser.fftSize = 64;
			analyser.smoothingTimeConstant = 0.78;
			freqData = new Uint8Array(analyser.frequencyBinCount);

			masterGain.connect(compressor);
			compressor.connect(analyser);
			analyser.connect(audioCtx.destination);

			var sampleCount = Math.floor(audioCtx.sampleRate * 0.5);
			noiseBuffer = audioCtx.createBuffer(1, sampleCount, audioCtx.sampleRate);
			var data = noiseBuffer.getChannelData(0);
			for (var i = 0; i < sampleCount; i++) {
				data[i] = Math.random() * 2 - 1;
			}
		}
		return true;
	}

	function scheduleKick(time) {
		var osc = audioCtx.createOscillator();
		var gain = audioCtx.createGain();
		osc.type = "sine";
		osc.frequency.setValueAtTime(145, time);
		osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);

		gain.gain.setValueAtTime(0.0001, time);
		gain.gain.linearRampToValueAtTime(0.9, time + 0.005);
		gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);

		osc.connect(gain);
		gain.connect(masterGain);
		osc.start(time);
		osc.stop(time + 0.26);
	}

	function scheduleSnare(time) {
		var noise = audioCtx.createBufferSource();
		noise.buffer = noiseBuffer;
		var filter = audioCtx.createBiquadFilter();
		filter.type = "bandpass";
		filter.frequency.setValueAtTime(1900, time);
		filter.Q.setValueAtTime(0.9, time);

		var nGain = audioCtx.createGain();
		nGain.gain.setValueAtTime(0.0001, time);
		nGain.gain.linearRampToValueAtTime(0.36, time + 0.004);
		nGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);

		noise.connect(filter);
		filter.connect(nGain);
		nGain.connect(masterGain);
		noise.start(time);
		noise.stop(time + 0.16);

		var body = audioCtx.createOscillator();
		var bGain = audioCtx.createGain();
		body.type = "triangle";
		body.frequency.setValueAtTime(210, time);
		body.frequency.exponentialRampToValueAtTime(115, time + 0.07);

		bGain.gain.setValueAtTime(0.0001, time);
		bGain.gain.linearRampToValueAtTime(0.24, time + 0.004);
		bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);

		body.connect(bGain);
		bGain.connect(masterGain);
		body.start(time);
		body.stop(time + 0.1);
	}

	function scheduleHiHat(time, isOpen) {
		var noise = audioCtx.createBufferSource();
		noise.buffer = noiseBuffer;
		var filter = audioCtx.createBiquadFilter();
		filter.type = "highpass";
		filter.frequency.setValueAtTime(isOpen ? 7200 : 8800, time);

		var gain = audioCtx.createGain();
		var duration = isOpen ? 0.16 : 0.045;
		var peak = isOpen ? 0.18 : 0.095;

		gain.gain.setValueAtTime(0.0001, time);
		gain.gain.linearRampToValueAtTime(peak, time + 0.002);
		gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

		noise.connect(filter);
		filter.connect(gain);
		gain.connect(masterGain);
		noise.start(time);
		noise.stop(time + duration + 0.02);
	}

	function scheduleBass(time, midi, stepDur) {
		var freq = midiToFreq(midi);
		var osc = audioCtx.createOscillator();
		var filter = audioCtx.createBiquadFilter();
		var gain = audioCtx.createGain();

		osc.type = "sawtooth";
		osc.frequency.setValueAtTime(freq, time);

		filter.type = "lowpass";
		filter.frequency.setValueAtTime(900, time);
		filter.frequency.exponentialRampToValueAtTime(220, time + stepDur * 1.4);
		filter.Q.setValueAtTime(2.6, time);

		gain.gain.setValueAtTime(0.0001, time);
		gain.gain.linearRampToValueAtTime(0.32, time + 0.008);
		gain.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 1.55);

		osc.connect(filter);
		filter.connect(gain);
		gain.connect(masterGain);
		osc.start(time);
		osc.stop(time + stepDur * 1.6);
	}

	function scheduleChordStab(time, notes, stepDur) {
		var filter = audioCtx.createBiquadFilter();
		filter.type = "lowpass";
		filter.frequency.setValueAtTime(2200, time);
		filter.frequency.exponentialRampToValueAtTime(680, time + stepDur * 2.2);

		var gain = audioCtx.createGain();
		gain.gain.setValueAtTime(0.0001, time);
		gain.gain.linearRampToValueAtTime(0.11, time + 0.01);
		gain.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 2.3);

		filter.connect(gain);
		gain.connect(masterGain);

		for (var i = 0; i < notes.length; i++) {
			var osc = audioCtx.createOscillator();
			osc.type = i % 2 === 0 ? "triangle" : "sawtooth";
			osc.frequency.setValueAtTime(midiToFreq(notes[i]), time);
			osc.detune.setValueAtTime((i - 1.5) * 4, time);
			osc.connect(filter);
			osc.start(time);
			osc.stop(time + stepDur * 2.4);
		}
	}

	function scheduleSparkle(time, midi, stepDur) {
		var osc = audioCtx.createOscillator();
		var gain = audioCtx.createGain();
		osc.type = "sine";
		osc.frequency.setValueAtTime(midiToFreq(midi), time);

		gain.gain.setValueAtTime(0.0001, time);
		gain.gain.linearRampToValueAtTime(0.075, time + 0.008);
		gain.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 1.9);

		osc.connect(gain);
		gain.connect(masterGain);
		osc.start(time);
		osc.stop(time + stepDur * 2);
	}

	function scheduleStep(step, bar, time, stepDur) {
		var track = SYNTH_TRACKS[currentSynthTrackIndex];
		var chord = track.chords[bar % track.chords.length];

		if (step % 4 === 0) {
			scheduleKick(time);
		}
		if (step === 4 || step === 12) {
			scheduleSnare(time);
		}
		if (step % 4 === 2) {
			scheduleHiHat(time, true);
		} else if (step % 2 === 0) {
			scheduleHiHat(time, false);
		}

		var bassOffset = track.bassPattern[step];
		if (bassOffset >= 0) {
			scheduleBass(time, chord.bass + bassOffset, stepDur);
		}

		if (track.stabSteps.indexOf(step) !== -1) {
			scheduleChordStab(time, chord.notes, stepDur);
		}

		if (step % 4 === 2) {
			var arpNote = chord.arp[Math.floor(step / 4) % chord.arp.length];
			scheduleSparkle(time, arpNote, stepDur);
		}
	}

	function runScheduler() {
		if (!isPlaying || !audioCtx) {
			return;
		}
		var track = SYNTH_TRACKS[currentSynthTrackIndex];
		var stepDur = 60 / track.bpm / 4;

		if (nextNoteTime < audioCtx.currentTime - 0.5) {
			nextNoteTime = audioCtx.currentTime + 0.04;
		}

		var stepsThisTick = 0;
		while (nextNoteTime < audioCtx.currentTime + LOOKAHEAD_SEC && stepsThisTick < 8) {
			scheduleStep(currentStep, barIndex, nextNoteTime, stepDur);
			nextNoteTime += stepDur;
			currentStep += 1;
			stepsThisTick += 1;
			if (currentStep >= 16) {
				currentStep = 0;
				barIndex = (barIndex + 1) % track.chords.length;
			}
		}
	}

	function stopVisualizer() {
		if (vizRafId !== null) {
			cancelAnimationFrame(vizRafId);
			vizRafId = null;
		}
		setRestingBars();
	}

	function renderVisualizer() {
		if (!isPlaying || !analyser || reducedMotionQuery.matches) {
			stopVisualizer();
			return;
		}
		analyser.getByteFrequencyData(freqData);
		var barCount = bars.length;
		var usableBins = Math.min(freqData.length, 24);
		for (var i = 0; i < barCount; i++) {
			var bin = Math.floor((i / barCount) * usableBins);
			var level = freqData[bin] / 255;
			var scale = Math.max(0.12, Math.min(1, level * 1.15));
			bars[i].style.transform = "scaleY(" + scale.toFixed(3) + ")";
		}
		vizRafId = requestAnimationFrame(renderVisualizer);
	}

	function startVisualizer() {
		stopVisualizer();
		if (isPlaying && !reducedMotionQuery.matches) {
			vizRafId = requestAnimationFrame(renderVisualizer);
		}
	}

	function resolveRadioBrowserUrl(stationUuid) {
		if (!stationUuid || typeof fetch !== "function") {
			return Promise.resolve(null);
		}
		var index = 0;
		function tryNextServer() {
			if (index >= RADIO_BROWSER_SERVERS.length) {
				return Promise.resolve(null);
			}
			var server = RADIO_BROWSER_SERVERS[index++];
			var endpoint = server + "/json/url/" + encodeURIComponent(stationUuid);
			return fetch(endpoint)
				.then(function (response) {
					if (!response || !response.ok) {
						return tryNextServer();
					}
					return response.json();
				})
				.then(function (data) {
					if (data && data.ok && typeof data.url === "string" && data.url.trim()) {
						return data.url.trim();
					}
					return tryNextServer();
				})
				.catch(function () {
					return tryNextServer();
				});
		}
		return tryNextServer();
	}

	function destroyHlsInstance() {
		if (hlsInstance) {
			try {
				hlsInstance.destroy();
			} catch (err) {}
			hlsInstance = null;
		}
	}

	function loadHlsLibrary() {
		if (typeof window !== "undefined" && typeof window.Hls === "function") {
			return Promise.resolve(window.Hls);
		}
		if (hlsLoadPromise) {
			return hlsLoadPromise;
		}
		hlsLoadPromise = new Promise(function (resolve, reject) {
			var script = document.createElement("script");
			script.src = HLS_JS_CDN_URL;
			script.async = true;
			script.onload = function () {
				if (typeof window.Hls === "function") {
					resolve(window.Hls);
				} else {
					hlsLoadPromise = null;
					reject(new Error("hls.js unavailable"));
				}
			};
			script.onerror = function () {
				hlsLoadPromise = null;
				reject(new Error("Failed to load hls.js"));
			};
			document.head.appendChild(script);
		});
		return hlsLoadPromise;
	}

	function handleStreamFailure(station, reqId, allowUuidFallback) {
		if (reqId !== streamRequestId) {
			return;
		}
		if (allowUuidFallback && station && station.stationUuid) {
			streamAllowUuidFallback = false;
			resolveRadioBrowserUrl(station.stationUuid).then(function (resolvedUrl) {
				if (reqId !== streamRequestId) {
					return;
				}
				var pageIsHttps = typeof window !== "undefined" && window.location && window.location.protocol === "https:";
				var wouldDowngrade = pageIsHttps && /^https:/i.test(station.streamUrl || "") && /^http:/i.test(resolvedUrl || "");
				if (resolvedUrl && resolvedUrl !== station.streamUrl && !wouldDowngrade) {
					station.streamUrl = resolvedUrl;
					playStreamUrl(station, resolvedUrl, reqId, false);
					return;
				}
				isPlaying = false;
				updateTrackUI("Stream unavailable");
			});
			return;
		}
		isPlaying = false;
		updateTrackUI("Stream unavailable");
	}

	function playStreamUrl(station, url, reqId, allowUuidFallback) {
		if (reqId !== streamRequestId || !streamAudio) {
			return;
		}
		streamAllowUuidFallback = Boolean(allowUuidFallback);
		destroyHlsInstance();

		var vol = parseVolumeValue(volumeInput.value, 0.35);
		streamAudio.volume = vol;
		streamAudio.muted = vol === 0;

		var canPlayNativeHls =
			streamAudio.canPlayType && streamAudio.canPlayType("application/vnd.apple.mpegurl");

		if (isHlsStreamUrl(url) && !canPlayNativeHls) {
			loadHlsLibrary()
				.then(function (HlsLib) {
					if (reqId !== streamRequestId || !streamAudio) {
						return;
					}
					if (!HlsLib || (typeof HlsLib.isSupported === "function" && !HlsLib.isSupported())) {
						handleStreamFailure(station, reqId, allowUuidFallback);
						return;
					}
					var hls = new HlsLib();
					hlsInstance = hls;
					hls.on(HlsLib.Events.MANIFEST_PARSED, function () {
						if (reqId !== streamRequestId || !streamAudio) {
							return;
						}
						try {
							var hlsPlayResult = streamAudio.play();
							if (hlsPlayResult && typeof hlsPlayResult.then === "function") {
								hlsPlayResult
									.then(function () {
										if (reqId !== streamRequestId) {
											return;
										}
										isPlaying = true;
										updateTrackUI();
									})
									.catch(function (err) {
										if (reqId !== streamRequestId) {
											return;
										}
										if (err && err.name === "NotAllowedError") {
											isPlaying = false;
											updateTrackUI("Click play to start");
											return;
										}
										handleStreamFailure(station, reqId, allowUuidFallback);
									});
							}
						} catch (err) {
							handleStreamFailure(station, reqId, allowUuidFallback);
						}
					});
					hls.on(HlsLib.Events.ERROR, function (_event, data) {
						if (reqId !== streamRequestId) {
							return;
						}
						if (data && data.fatal) {
							destroyHlsInstance();
							handleStreamFailure(station, reqId, allowUuidFallback);
						}
					});
					hls.loadSource(url);
					hls.attachMedia(streamAudio);
				})
				.catch(function () {
					handleStreamFailure(station, reqId, allowUuidFallback);
				});
			return;
		}

		streamAudio.src = url;
		try {
			var playResult = streamAudio.play();
			if (playResult && typeof playResult.then === "function") {
				playResult
					.then(function () {
						if (reqId !== streamRequestId) {
							return;
						}
						isPlaying = true;
						updateTrackUI();
					})
					.catch(function (err) {
						if (reqId !== streamRequestId) {
							return;
						}
						if (err && err.name === "NotAllowedError") {
							isPlaying = false;
							updateTrackUI("Click play to start");
							return;
						}
						handleStreamFailure(station, reqId, allowUuidFallback);
					});
			}
		} catch (err) {
			handleStreamFailure(station, reqId, allowUuidFallback);
		}
	}

	function ensureStreamAudio() {
		if (typeof Audio === "undefined") {
			return false;
		}
		if (!streamAudio) {
			streamAudio = new Audio();
			streamAudio.preload = "none";
			var initialVol = parseVolumeValue(volumeInput.value, 0.35);
			streamAudio.volume = initialVol;
			streamAudio.muted = initialVol === 0;

			streamAudio.addEventListener("playing", function () {
				if (
					activeStreamReqId !== streamRequestId ||
					getCurrentStation().type !== "stream" ||
					!shouldAutoPlayOnSwitch
				) {
					return;
				}
				isPlaying = true;
				updateTrackUI();
			});

			streamAudio.addEventListener("waiting", function () {
				if (activeStreamReqId !== streamRequestId || !isPlaying || getCurrentStation().type !== "stream") {
					return;
				}
				updateTrackUI("Buffering...");
			});

			streamAudio.addEventListener("stalled", function () {
				if (activeStreamReqId !== streamRequestId || !isPlaying || getCurrentStation().type !== "stream") {
					return;
				}
				updateTrackUI("Buffering...");
			});

			streamAudio.addEventListener("error", function () {
				if (
					activeStreamReqId !== streamRequestId ||
					!streamAudio.getAttribute("src") ||
					getCurrentStation().type !== "stream" ||
					!shouldAutoPlayOnSwitch
				) {
					return;
				}
				handleStreamFailure(getCurrentStation(), activeStreamReqId, streamAllowUuidFallback);
			});
		}
		return true;
	}

	function stopStreamEngine() {
		streamRequestId += 1;
		activeStreamReqId = -1;
		streamAllowUuidFallback = false;
		destroyHlsInstance();
		if (streamAudio) {
			streamAudio.pause();
			streamAudio.removeAttribute("src");
			streamAudio.load();
		}
	}

	function stopSynthEngine() {
		if (schedulerId !== null) {
			clearInterval(schedulerId);
			schedulerId = null;
		}
		trackTimer.pause();
		stopVisualizer();
		if (audioCtx && masterGain) {
			masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.015);
			if (audioCtx.state === "running" && typeof audioCtx.suspend === "function") {
				audioCtx.suspend().catch(function () {});
			}
		}
	}

	function startStreamPlayback(station) {
		stopSynthEngine();
		trackTimer.reset();
		stopVisualizer();

		if (!station.streamUrl && !station.stationUuid) {
			isPlaying = false;
			updateTrackUI("Stream URL not set");
			return;
		}
		if (!ensureStreamAudio()) {
			isPlaying = false;
			updateTrackUI("Audio playback unavailable");
			return;
		}

		streamRequestId += 1;
		var reqId = streamRequestId;
		activeStreamReqId = reqId;

		isPlaying = true;
		updateTrackUI("Connecting...");

		if (!station.streamUrl && station.stationUuid) {
			resolveRadioBrowserUrl(station.stationUuid).then(function (resolvedUrl) {
				if (reqId !== streamRequestId) {
					return;
				}
				if (!resolvedUrl) {
					isPlaying = false;
					updateTrackUI("Stream unavailable");
					return;
				}
				station.streamUrl = resolvedUrl;
				playStreamUrl(station, resolvedUrl, reqId, false);
			});
			return;
		}

		playStreamUrl(station, station.streamUrl, reqId, Boolean(station.stationUuid));

		if (station.stationUuid && !clickedStationUuids[station.stationUuid]) {
			clickedStationUuids[station.stationUuid] = true;
			resolveRadioBrowserUrl(station.stationUuid);
		}
	}

	function startSynthPlayback() {
		stopStreamEngine();
		if (!ensureAudioGraph()) {
			isPlaying = false;
			updateTrackUI("Web Audio unavailable");
			return;
		}

		var targetGain = parseVolumeValue(volumeInput.value, 0.35);
		masterGain.gain.setTargetAtTime(targetGain, audioCtx.currentTime, 0.02);

		var begin = function () {
			if (getCurrentStation().type !== "synth" || !shouldAutoPlayOnSwitch) {
				return;
			}
			if (audioCtx.state !== "running") {
				isPlaying = false;
				updateTrackUI("Click play to start");
				return;
			}
			isPlaying = true;
			nextNoteTime = audioCtx.currentTime + 0.04;
			if (schedulerId !== null) {
				clearInterval(schedulerId);
			}
			runScheduler();
			schedulerId = setInterval(runScheduler, SCHEDULE_MS);
			trackTimer.start();
			updateTrackUI();
			startVisualizer();
		};

		if (audioCtx.state === "running") {
			begin();
		} else {
			try {
				var resumeResult = audioCtx.resume();
				if (resumeResult && typeof resumeResult.then === "function") {
					resumeResult.then(begin).catch(function () {
						isPlaying = false;
						updateTrackUI("Click play to start");
					});
				} else {
					begin();
				}
			} catch (e) {
				isPlaying = false;
				updateTrackUI("Click play to start");
			}
		}
	}

	function startPlayback() {
		shouldAutoPlayOnSwitch = true;
		var station = getCurrentStation();
		if (station.type === "synth") {
			startSynthPlayback();
		} else {
			startStreamPlayback(station);
		}
	}

	function stopPlayback(statusText) {
		isPlaying = false;
		shouldAutoPlayOnSwitch = false;
		stopStreamEngine();
		stopSynthEngine();
		updateTrackUI(statusText);
	}

	function togglePlay() {
		if (isPlaying) {
			stopPlayback();
		} else {
			startPlayback();
		}
	}

	function advanceSynthTrack(delta) {
		currentSynthTrackIndex = resolveStationIndex(currentSynthTrackIndex, delta, SYNTH_TRACKS.length);
		currentStep = 0;
		barIndex = 0;
		if (isPlaying && getCurrentStation().type === "synth") {
			if (audioCtx) {
				nextNoteTime = audioCtx.currentTime + 0.04;
			}
			trackTimer.resetAndStart();
		} else {
			trackTimer.reset();
		}
		updateTrackUI();
	}

	function applyStationChange(nextIndex) {
		var resumePlayback = isPlaying || shouldAutoPlayOnSwitch;
		stopStreamEngine();
		stopSynthEngine();
		trackTimer.reset();
		isPlaying = false;
		currentStationIndex = nextIndex;
		savePlayerState();
		if (resumePlayback) {
			startPlayback();
		} else {
			updateTrackUI();
		}
	}

	function switchStation(delta) {
		applyStationChange(resolveStationIndex(currentStationIndex, delta, stations.length));
	}

	function selectStation(target) {
		var nextIndex = -1;
		if (typeof target === "number" && Number.isFinite(target)) {
			var idx = Math.floor(target);
			if (idx >= 0 && idx < stations.length) {
				nextIndex = idx;
			}
		} else if (typeof target === "string") {
			for (var i = 0; i < stations.length; i++) {
				if (stations[i].id === target) {
					nextIndex = i;
					break;
				}
			}
		}
		if (nextIndex === -1) {
			return false;
		}
		applyStationChange(nextIndex);
		return true;
	}

	function setStations(nextStations) {
		var resumePlayback = isPlaying || shouldAutoPlayOnSwitch;
		stopStreamEngine();
		stopSynthEngine();
		trackTimer.reset();
		isPlaying = false;
		stations = normalizeStations(nextStations);
		currentStationIndex = 0;
		if (resumePlayback) {
			startPlayback();
		} else {
			updateTrackUI();
		}
		return getStationsCopy();
	}

	function getStationsCopy() {
		return stations.map(function (station) {
			return {
				id: station.id,
				type: station.type,
				title: station.title,
				subtitle: station.subtitle,
				stationUuid: station.stationUuid,
				streamUrl: station.streamUrl
			};
		});
	}

	function handleThemeChange(theme, userInitiated) {
		if (theme === "disco") {
			player.hidden = false;
			if (userInitiated) {
				startPlayback();
			} else {
				shouldAutoPlayOnSwitch = false;
				updateTrackUI("Press play for disco");
				setRestingBars();
			}
		} else {
			stopPlayback();
			trackTimer.reset();
			player.hidden = true;
		}
	}

	playBtn.addEventListener("click", togglePlay);

	prevBtn.addEventListener("click", function () {
		switchStation(-1);
	});

	nextBtn.addEventListener("click", function () {
		switchStation(1);
	});

	if (muteBtn) {
		muteBtn.addEventListener("click", toggleMute);
	}

	function endVolumeDrag(event) {
		if (!isDraggingVolume) {
			return;
		}
		isDraggingVolume = false;
		if (event && typeof event.pointerId === "number" && typeof volumeInput.releasePointerCapture === "function") {
			try {
				volumeInput.releasePointerCapture(event.pointerId);
			} catch (err) {}
		}
	}

	volumeInput.addEventListener("pointerdown", function (event) {
		if (event.pointerType === "mouse" && event.button !== 0) {
			return;
		}
		event.preventDefault();
		volumeInput.focus();
		isDraggingVolume = true;
		if (typeof event.pointerId === "number" && typeof volumeInput.setPointerCapture === "function") {
			try {
				volumeInput.setPointerCapture(event.pointerId);
			} catch (err) {}
		}
		updateVolumeFromClientX(event.clientX);
	});

	volumeInput.addEventListener("pointermove", function (event) {
		if (!isDraggingVolume) {
			return;
		}
		updateVolumeFromClientX(event.clientX);
	});

	volumeInput.addEventListener("pointerup", endVolumeDrag);
	volumeInput.addEventListener("pointercancel", endVolumeDrag);
	volumeInput.addEventListener("lostpointercapture", endVolumeDrag);

	volumeInput.addEventListener("input", function () {
		applyVolume(parseVolumeValue(volumeInput.value, 0.35));
	});

	volumeInput.addEventListener("change", function () {
		applyVolume(parseVolumeValue(volumeInput.value, 0.35));
	});

	exitBtn.addEventListener("click", function () {
		if (typeof window.setSiteTheme === "function") {
			window.setSiteTheme("light", true);
		} else {
			var toggle = document.getElementById("theme-toggle");
			if (toggle) {
				toggle.click();
			}
		}
	});

	window.addEventListener("themechange", function (event) {
		var detail = event && event.detail ? event.detail : {};
		handleThemeChange(detail.theme, Boolean(detail.userInitiated));
	});

	if (typeof reducedMotionQuery.addEventListener === "function") {
		reducedMotionQuery.addEventListener("change", function () {
			if (reducedMotionQuery.matches) {
				stopVisualizer();
			} else if (isPlaying) {
				startVisualizer();
			}
		});
	}

	root.discoPlayer = {
		play: startPlayback,
		pause: stopPlayback,
		togglePlay: togglePlay,
		nextTrack: function () { switchStation(1); },
		prevTrack: function () { switchStation(-1); },
		nextStation: function () { switchStation(1); },
		prevStation: function () { switchStation(-1); },
		selectStation: selectStation,
		setStations: setStations,
		getStations: getStationsCopy,
		getStationIndex: function () { return currentStationIndex; },
		getCurrentStation: function () {
			var station = getCurrentStation();
			return {
				id: station.id,
				type: station.type,
				title: station.title,
				subtitle: station.subtitle,
				stationUuid: station.stationUuid,
				streamUrl: station.streamUrl
			};
		},
		getSynthTrackIndex: function () { return currentSynthTrackIndex; },
		getSynthTrackTitle: function () { return SYNTH_TRACKS[currentSynthTrackIndex].title; },
		setVolume: applyVolume,
		toggleMute: toggleMute,
		isMuted: function () { return isMuted; },
		isPlaying: function () { return isPlaying; },
		getTrackIndex: function () { return currentStationIndex; },
		getTrackTitle: function () { return getCurrentStation().title; },
		AUTO_ADVANCE_MS: AUTO_ADVANCE_MS
	};

	var initialVolume = parseVolumeValue(volumeInput.value, 0.35);
	try {
		var savedRaw = typeof localStorage !== "undefined" ? localStorage.getItem(PLAYER_STORAGE_KEY) : null;
		var restored = parseSavedPlayerState(savedRaw, stations);
		if (restored) {
			currentStationIndex = restored.stationIndex;
			lastNonZeroVolume = restored.lastNonZeroVolume;
			isMuted = restored.isMuted;
			initialVolume = restored.volume;
		}
	} catch (err) {}

	applyVolume(initialVolume);
	isPlayerInitialized = true;
	setRestingBars();
	updateTrackUI("Press play for disco");
	if (document.documentElement.dataset.theme === "disco") {
		handleThemeChange("disco", false);
	}
})(typeof window !== "undefined" ? window : globalThis);
