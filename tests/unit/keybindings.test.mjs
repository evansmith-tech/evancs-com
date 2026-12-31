import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
	STORAGE_KEY,
	CHORD_TIMEOUT_MS,
	isEditableTarget,
	createKeybindingsController
} = require("../../assets/js/keybindings.js");

function createMemoryStorage(initial = {}) {
	const map = new Map(Object.entries(initial));
	return {
		getItem: (k) => (map.has(k) ? map.get(k) : null),
		setItem: (k, v) => map.set(k, String(v)),
		removeItem: (k) => map.delete(k)
	};
}

function makeHarness(overrides = {}) {
	const calls = [];
	const storage = overrides.storage || createMemoryStorage();
	const state = {
		disco: Boolean(overrides.disco),
		dialogOpen: Boolean(overrides.dialogOpen),
		reducedMotion: Boolean(overrides.reducedMotion)
	};
	const rafQueue = [];
	let nextRafId = 1;

	const controller = createKeybindingsController({
		storage,
		isDiscoMode: () => state.disco,
		isDialogOpen: () => state.dialogOpen,
		isReducedMotion: () => state.reducedMotion,
		rafFn: (cb) => {
			const id = nextRafId++;
			rafQueue.push({ id, cb });
			return id;
		},
		cancelRafFn: (id) => {
			const idx = rafQueue.findIndex((item) => item.id === id);
			if (idx !== -1) {
				rafQueue.splice(idx, 1);
			}
		},
		onEnabledChange: (enabled, userInitiated) => {
			calls.push(["enabledChange", enabled, userInitiated]);
		},
		actions: {
			scrollBy: (dy) => calls.push(["scrollBy", dy]),
			scrollHalfPage: (dir) => calls.push(["scrollHalfPage", dir]),
			scrollTop: () => calls.push(["scrollTop"]),
			scrollBottom: () => calls.push(["scrollBottom"]),
			goHome: () => calls.push(["goHome"]),
			historyBack: () => calls.push(["historyBack"]),
			historyForward: () => calls.push(["historyForward"]),
			openNavIndex: (i) => calls.push(["openNavIndex", i]),
			cycleTheme: () => calls.push(["cycleTheme"]),
			togglePlay: () => calls.push(["togglePlay"]),
			nextStation: () => calls.push(["nextStation"]),
			prevStation: () => calls.push(["prevStation"]),
			exitDisco: () => calls.push(["exitDisco"]),
			toggleHelp: () => calls.push(["toggleHelp"])
		}
	});

	return { controller, calls, storage, state, rafQueue };
}

function keyEvent(key, extra = {}) {
	let prevented = false;
	return {
		key,
		code: extra.code || (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key),
		shiftKey: Boolean(extra.shiftKey),
		ctrlKey: Boolean(extra.ctrlKey),
		metaKey: Boolean(extra.metaKey),
		altKey: Boolean(extra.altKey),
		repeat: Boolean(extra.repeat),
		target: extra.target || { tagName: "BODY" },
		preventDefault: () => {
			prevented = true;
		},
		wasPrevented: () => prevented
	};
}

test("dispatches single-key Vim navigation and theme bindings", () => {
	const { controller, calls } = makeHarness();

	controller.handleKeydown(keyEvent("j"));
	controller.handleKeydown(keyEvent("k"));
	controller.handleKeydown(keyEvent("d"));
	controller.handleKeydown(keyEvent("u"));
	controller.handleKeydown(keyEvent("G", { shiftKey: true }));
	controller.handleKeydown(keyEvent("H", { shiftKey: true }));
	controller.handleKeydown(keyEvent("L", { shiftKey: true }));
	controller.handleKeydown(keyEvent("1"));
	controller.handleKeydown(keyEvent("5"));
	controller.handleKeydown(keyEvent("t"));
	controller.handleKeydown(keyEvent("?", { shiftKey: true }));

	assert.deepEqual(calls, [
		["scrollBy", 80],
		["scrollBy", -80],
		["scrollHalfPage", 1],
		["scrollHalfPage", -1],
		["scrollBottom"],
		["historyBack"],
		["historyForward"],
		["openNavIndex", 0],
		["openNavIndex", 4],
		["cycleTheme"],
		["toggleHelp"]
	]);
});

test("supports multi-key chords gg and g h with timeout expiration", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
	const { controller, calls } = makeHarness();

	controller.handleKeydown(keyEvent("g"));
	assert.equal(controller.getPendingChord(), "g");
	controller.handleKeydown(keyEvent("g"));
	assert.deepEqual(calls, [["scrollTop"]]);

	controller.handleKeydown(keyEvent("g"));
	controller.handleKeydown(keyEvent("h"));
	assert.deepEqual(calls, [["scrollTop"], ["goHome"]]);

	controller.handleKeydown(keyEvent("g"));
	t.mock.timers.tick(CHORD_TIMEOUT_MS + 1);
	assert.equal(controller.getPendingChord(), null);
	controller.handleKeydown(keyEvent("g"));
	assert.equal(calls.length, 2);
	assert.equal(controller.getPendingChord(), "g");
});

test("disco shortcuts only trigger when Disco Mode is active", () => {
	const { controller, calls, state } = makeHarness({ disco: false });

	controller.handleKeydown(keyEvent("m"));
	controller.handleKeydown(keyEvent(" "));
	controller.handleKeydown(keyEvent("n"));
	controller.handleKeydown(keyEvent("p"));
	controller.handleKeydown(keyEvent("]"));
	controller.handleKeydown(keyEvent("["));
	controller.handleKeydown(keyEvent("Escape"));
	assert.deepEqual(calls, []);

	state.disco = true;
	const spaceEvent = keyEvent(" ");
	controller.handleKeydown(spaceEvent);
	assert.equal(spaceEvent.wasPrevented(), true);
	controller.handleKeydown(keyEvent("m"));
	controller.handleKeydown(keyEvent("n"));
	controller.handleKeydown(keyEvent("]"));
	controller.handleKeydown(keyEvent("p"));
	controller.handleKeydown(keyEvent("["));
	controller.handleKeydown(keyEvent("Escape"));

	assert.deepEqual(calls, [
		["togglePlay"],
		["togglePlay"],
		["nextStation"],
		["nextStation"],
		["prevStation"],
		["prevStation"],
		["exitDisco"]
	]);
});

test("Space is ignored on interactive controls so buttons stay native", () => {
	const { controller, calls } = makeHarness({ disco: true });
	const btnEvent = keyEvent(" ", { target: { tagName: "BUTTON" } });
	assert.equal(controller.handleKeydown(btnEvent), false);
	assert.equal(btnEvent.wasPrevented(), false);
	assert.deepEqual(calls, []);
});

test("tracks held j/k keys and clears them on keyup and blur reset", (t) => {
	t.mock.timers.enable({ apis: ["Date"] });
	const { controller, calls, rafQueue } = makeHarness();

	controller.handleKeydown(keyEvent("j", { code: "KeyJ" }));
	assert.deepEqual(controller.getHeldCodes(), ["KeyJ"]);

	t.mock.timers.tick(200);
	assert.equal(rafQueue.length > 0, true);
	rafQueue.shift().cb(200);
	rafQueue.shift().cb(216);
	assert.equal(calls.length >= 2, true);

	controller.handleKeyup(keyEvent("j", { code: "KeyJ" }));
	assert.deepEqual(controller.getHeldCodes(), []);

	controller.handleKeydown(keyEvent("k", { code: "KeyK" }));
	assert.deepEqual(controller.getHeldCodes(), ["KeyK"]);
	controller.resetTransientState();
	assert.deepEqual(controller.getHeldCodes(), []);
});

test("ignores editable targets and modifier combinations", () => {
	const { controller, calls } = makeHarness({ disco: true });

	assert.equal(isEditableTarget({ tagName: "INPUT" }), true);
	assert.equal(isEditableTarget({ tagName: "TEXTAREA" }), true);
	assert.equal(isEditableTarget({ tagName: "SELECT" }), true);
	assert.equal(isEditableTarget({ tagName: "DIV", isContentEditable: true }), true);

	assert.equal(controller.handleKeydown(keyEvent("j", { target: { tagName: "INPUT" } })), false);
	assert.equal(controller.handleKeydown(keyEvent("t", { metaKey: true })), false);
	assert.equal(controller.handleKeydown(keyEvent("t", { ctrlKey: true })), false);
	assert.equal(controller.handleKeydown(keyEvent("t", { altKey: true })), false);
	assert.deepEqual(calls, []);
});

test("speech-to-text toggle disables all single-key shortcuts and persists", () => {
	const storage = createMemoryStorage();
	const { controller, calls } = makeHarness({ storage, disco: true });

	controller.setEnabled(false, true);
	assert.equal(storage.getItem(STORAGE_KEY), "disabled");
	assert.equal(controller.isEnabled(), false);

	controller.handleKeydown(keyEvent("j"));
	controller.handleKeydown(keyEvent("t"));
	controller.handleKeydown(keyEvent("m"));
	controller.handleKeydown(keyEvent("?"));
	assert.deepEqual(calls, [["enabledChange", false, true]]);

	controller.setEnabled(true, true);
	assert.equal(storage.getItem(STORAGE_KEY), null);
	controller.handleKeydown(keyEvent("j"));
	assert.deepEqual(calls, [
		["enabledChange", false, true],
		["enabledChange", true, true],
		["scrollBy", 80]
	]);
});
