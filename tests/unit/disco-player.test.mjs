import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
	AUTO_ADVANCE_MS,
	PLAYER_STORAGE_KEY,
	DEFAULT_STATIONS,
	isHlsStreamUrl,
	normalizeStations,
	resolveStationIndex,
	parseSavedPlayerState,
	parseVolumeValue,
	calculateSliderValue,
	createTrackTimer
} = require("../../assets/js/disco-player.js");

test("parseSavedPlayerState restores valid state, handles mute, and falls back safely", () => {
	assert.equal(PLAYER_STORAGE_KEY, "disco-player-state");

	assert.deepEqual(
		parseSavedPlayerState(
			JSON.stringify({
				stationId: "synth-disco-fm",
				volume: 0.65,
				isMuted: false,
				lastNonZeroVolume: 0.65
			}),
			DEFAULT_STATIONS
		),
		{
			stationIndex: 4,
			stationId: "synth-disco-fm",
			volume: 0.65,
			lastNonZeroVolume: 0.65,
			isMuted: false
		}
	);

	assert.deepEqual(
		parseSavedPlayerState(
			JSON.stringify({
				stationId: "unknown-station",
				volume: 0.4,
				isMuted: true,
				lastNonZeroVolume: 0.72
			}),
			DEFAULT_STATIONS
		),
		{
			stationIndex: 0,
			stationId: DEFAULT_STATIONS[0].id,
			volume: 0,
			lastNonZeroVolume: 0.72,
			isMuted: true
		}
	);

	assert.deepEqual(
		parseSavedPlayerState(
			JSON.stringify({
				stationId: "pal-nostalji",
				volume: 0,
				isMuted: false,
				lastNonZeroVolume: 0
			}),
			DEFAULT_STATIONS
		),
		{
			stationIndex: 3,
			stationId: "pal-nostalji",
			volume: 0,
			lastNonZeroVolume: 0.35,
			isMuted: true
		}
	);

	assert.equal(parseSavedPlayerState("{not json", DEFAULT_STATIONS), null);
	assert.equal(parseSavedPlayerState("", DEFAULT_STATIONS), null);
	assert.equal(parseSavedPlayerState(null, DEFAULT_STATIONS), null);
});

test("DEFAULT_STATIONS contains the 4 configured radio stations and Synth Disco FM", () => {
	assert.ok(Array.isArray(DEFAULT_STATIONS));
	assert.equal(DEFAULT_STATIONS.length, 5);
	assert.deepEqual(
		DEFAULT_STATIONS.map((s) => s.title),
		[
			"Pulse 102.7 FM (The Hits)",
			"MEGATON CAFE RADIO",
			"1940s Radio HS - Pumpkin FM",
			"Pal Nostalji",
			"Synth Disco FM"
		]
	);
	assert.equal(DEFAULT_STATIONS[0].stationUuid, "2b01f54c-3e79-4bda-b1f5-eb7563f81362");
	assert.equal(DEFAULT_STATIONS[0].streamUrl, "https://a10.asurahosting.com:7100/radio.mp3");
	assert.equal(DEFAULT_STATIONS[1].stationUuid, "5d6cfbe8-d086-472e-a92e-3338284671c4");
	assert.equal(DEFAULT_STATIONS[2].stationUuid, "dbb7ac2b-cda4-42ef-9e7a-18c62dade3f6");
	assert.equal(DEFAULT_STATIONS[3].stationUuid, "1f5379f5-4c5e-4de8-8939-3f8e80383989");
	assert.equal(DEFAULT_STATIONS[4].type, "synth");
});

test("isHlsStreamUrl detects .m3u8 stream URLs", () => {
	assert.equal(isHlsStreamUrl("https://moondigitalmaster.radyotvonline.net/palnostalji/playlist.m3u8"), true);
	assert.equal(isHlsStreamUrl("https://example.com/live.M3U8?token=abc"), true);
	assert.equal(isHlsStreamUrl("https://a10.asurahosting.com:7100/radio.mp3"), false);
	assert.equal(isHlsStreamUrl(""), false);
	assert.equal(isHlsStreamUrl(null), false);
});

test("normalizeStations trims fields, filters invalid entries, and falls back", () => {
	const normalized = normalizeStations([
		null,
		{ type: "unknown", title: "Bad" },
		{ type: "stream", title: "   " },
		{
			id: "  my-club  ",
			type: "stream",
			title: "  Neon Club  ",
			subtitle: "  24/7 House  ",
			stationUuid: "  abc-123  ",
			streamUrl: "  https://example.com/stream.mp3  "
		},
		{
			type: "synth",
			title: "Synth FM",
			stationUuid: "ignored-uuid",
			streamUrl: "https://ignored.example.com/a.mp3"
		}
	]);

	assert.deepEqual(normalized, [
		{
			id: "my-club",
			type: "stream",
			title: "Neon Club",
			subtitle: "24/7 House",
			stationUuid: "abc-123",
			streamUrl: "https://example.com/stream.mp3"
		},
		{
			id: "station-4",
			type: "synth",
			title: "Synth FM",
			subtitle: "",
			stationUuid: "",
			streamUrl: ""
		}
	]);

	assert.deepEqual(normalizeStations([]), normalizeStations(DEFAULT_STATIONS));
	assert.deepEqual(normalizeStations("invalid"), normalizeStations(DEFAULT_STATIONS));
});

test("resolveStationIndex wraps forward, backward, and with large deltas", () => {
	assert.equal(resolveStationIndex(0, 1, 3), 1);
	assert.equal(resolveStationIndex(2, 1, 3), 0);
	assert.equal(resolveStationIndex(0, -1, 3), 2);
	assert.equal(resolveStationIndex(1, -5, 3), 2);
	assert.equal(resolveStationIndex(1, 7, 3), 2);
	assert.equal(resolveStationIndex(2, 1, 0), 0);
});

test("AUTO_ADVANCE_MS is exactly 2 minutes", () => {
	assert.equal(AUTO_ADVANCE_MS, 120000);
});

test("parseVolumeValue preserves zero and clamps valid values", () => {
	assert.equal(parseVolumeValue("0", 0.35), 0);
	assert.equal(parseVolumeValue(0, 0.35), 0);
	assert.equal(parseVolumeValue("0.75", 0.35), 0.75);
	assert.equal(parseVolumeValue("1.5", 0.35), 1);
	assert.equal(parseVolumeValue("-0.4", 0.35), 0);
	assert.equal(parseVolumeValue("", 0.35), 0.35);
	assert.equal(parseVolumeValue("not-a-number", 0.35), 0.35);
	assert.equal(parseVolumeValue(undefined, 0.35), 0.35);
});

test("calculateSliderValue maps pointer coordinates across the track", () => {
	const rect = { left: 100, width: 200 };
	assert.equal(calculateSliderValue(100, rect, 0, 1, 0.01), 0);
	assert.equal(calculateSliderValue(150, rect, 0, 1, 0.01), 0.25);
	assert.equal(calculateSliderValue(200, rect, 0, 1, 0.01), 0.5);
	assert.equal(calculateSliderValue(250, rect, 0, 1, 0.01), 0.75);
	assert.equal(calculateSliderValue(300, rect, 0, 1, 0.01), 1);
});

test("calculateSliderValue clamps out-of-bounds values and snaps to step", () => {
	const rect = { left: 50, width: 100 };
	assert.equal(calculateSliderValue(0, rect, 0, 1, 0.01), 0);
	assert.equal(calculateSliderValue(250, rect, 0, 1, 0.01), 1);
	assert.equal(calculateSliderValue(73.4, rect, 0, 1, 0.05), 0.25);
	assert.equal(calculateSliderValue(75, { left: 50, width: 0 }, 0, 1, 0.01), 0);
	assert.equal(calculateSliderValue(75, null, 0.1, 1, 0.01), 0.1);
});

test("createTrackTimer advances automatically after 2 minutes", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
	let advances = 0;

	const timer = createTrackTimer({
		autoAdvanceMs: AUTO_ADVANCE_MS,
		onAdvance: () => {
			advances += 1;
			timer.resetAndStart();
		}
	});

	timer.start();
	t.mock.timers.tick(119999);
	assert.equal(advances, 0);

	t.mock.timers.tick(1);
	assert.equal(advances, 1);

	t.mock.timers.tick(120000);
	assert.equal(advances, 2);

	timer.reset();
	t.mock.timers.tick(240000);
	assert.equal(advances, 2);
});

test("createTrackTimer preserves remaining time across pause and resume", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
	let advances = 0;

	const timer = createTrackTimer({
		autoAdvanceMs: AUTO_ADVANCE_MS,
		onAdvance: () => {
			advances += 1;
		}
	});

	timer.start();
	t.mock.timers.tick(45000);
	timer.pause();
	assert.equal(timer.getRemainingMs(), 75000);

	t.mock.timers.tick(120000);
	assert.equal(advances, 0);

	timer.start();
	t.mock.timers.tick(74999);
	assert.equal(advances, 0);

	t.mock.timers.tick(1);
	assert.equal(advances, 1);
});

test("createTrackTimer resetAndStart restarts full 2-minute countdown on manual skip", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
	let advances = 0;

	const timer = createTrackTimer({
		autoAdvanceMs: AUTO_ADVANCE_MS,
		onAdvance: () => {
			advances += 1;
		}
	});

	timer.start();
	t.mock.timers.tick(100000);
	timer.resetAndStart();

	t.mock.timers.tick(100000);
	assert.equal(advances, 0);

	t.mock.timers.tick(20000);
	assert.equal(advances, 1);
});
