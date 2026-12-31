import { test, expect } from "@playwright/test";

test.describe("Storage and Stuff blog", () => {
	test.beforeEach(async ({ page }) => {
		await page.route("**/*", (route) => {
			const url = route.request().url();
			if (
				url.includes("api.radio-browser.info") ||
				url.includes("asurahosting.com") ||
				url.includes("internet-radio.com") ||
				url.includes("radyotvonline.net") ||
				url.includes("cdn.jsdelivr.net/npm/hls.js")
			) {
				return route.abort();
			}
			return route.continue();
		});
		await page.goto("/");
		await page.evaluate(() => localStorage.clear());
		await page.reload();
	});

	test("uses consistent Evancs tab titles across pages", async ({ page }) => {
		const expectedTitles = [
			["/", "Evancs — Home"],
			["/reposts/", "Evancs — Reading List"],
			["/blogroll/", "Evancs — Blogroll"],
			["/paper-of-the-week-club/", "Evancs — Paper of the Week Club"],
			["/and-stuff/", "Evancs — and stuff"],
			["/about/", "Evancs — About"],
			["/credits/", "Evancs — Credits"],
			["/2026/09/07/no-graphics-api/", "Evancs — No Graphics API"]
		];

		for (const [route, title] of expectedTitles) {
			await page.goto(route);
			await expect(page).toHaveTitle(title);
		}

		await page.goto("/blogroll/");
		await expect(page.locator("#blogroll-page h1")).toHaveText("Blogroll");
	});

	test("serves the 🌊 emoji SVG favicon", async ({ page }) => {
		const icon = page.locator('link[rel="icon"]');
		await expect(icon).toHaveAttribute("type", "image/svg+xml");
		await expect(icon).toHaveAttribute("href", "/favicon.svg");

		const response = await page.request.get("/favicon.svg");
		expect(response.status()).toBe(200);
		expect(response.headers()["content-type"]).toContain("image/svg+xml");
		expect(await response.text()).toContain("🌊");
	});

	test("footer links to Credits page with Evan Smith first and looping movie crawl", async ({ page }) => {
		const footerLink = page.locator('#footer .copyright a[href="/credits/"]');
		await expect(footerLink).toBeVisible();
		await expect(footerLink).toHaveText("Credits");

		await footerLink.click();
		await expect(page).toHaveURL(/\/credits\/$/);
		await expect(page).toHaveTitle("Evancs — Credits");

		const primaryRoll = page.locator(".credits-roll").first();
		const text = await primaryRoll.innerText();
		const evanIndex = text.indexOf("Evan Smith");
		const mattIndex = text.indexOf("Matt Harzewski");
		expect(evanIndex).toBeGreaterThanOrEqual(0);
		expect(mattIndex).toBeGreaterThan(evanIndex);
		for (const credit of [
			"Ethan Schoonover",
			"Font Awesome",
			"Meteocons",
			"Jekyll",
			"jQuery",
			"hls.js",
			"Radio Browser"
		]) {
			expect(text).toContain(credit);
		}

		// Ensure mouse is outside the stage so :hover doesn't pause the crawl
		await page.mouse.move(4, 4);

		const reel = page.locator(".credits-reel");
		const stage = page.locator("#credits-stage");
		const pauseBtn = page.locator("#credits-pause");
		const viewToggleBtn = page.locator("#credits-view-toggle");
		const cloneRoll = page.locator(".credits-roll--clone");

		await expect.poll(() =>
			reel.evaluate((el) => {
				const s = getComputedStyle(el);
				return {
					name: s.animationName,
					iterations: s.animationIterationCount,
					playState: s.animationPlayState
				};
			})
		).toEqual({
			name: "credits-crawl",
			iterations: "infinite",
			playState: "running"
		});

		await pauseBtn.click();
		await expect(pauseBtn).toHaveText("Resume");
		await expect(stage).toHaveAttribute("data-paused", "true");
		await expect.poll(() => reel.evaluate((el) => getComputedStyle(el).animationPlayState)).toBe("paused");

		await pauseBtn.click();
		await expect(pauseBtn).toHaveText("Pause");
		await page.mouse.move(4, 4);
		await expect.poll(() => reel.evaluate((el) => getComputedStyle(el).animationPlayState)).toBe("running");

		await viewToggleBtn.click();
		await expect(stage).toHaveAttribute("data-view", "static");
		await expect(viewToggleBtn).toHaveText("Movie crawl");
		await expect(pauseBtn).toBeHidden();
		await expect(cloneRoll).toBeHidden();
		await expect.poll(() => reel.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");

		await viewToggleBtn.click();
		await expect(stage).not.toHaveAttribute("data-view", /.+/);
		await expect(viewToggleBtn).toHaveText("Static view");
		await expect(pauseBtn).toBeVisible();

		await page.emulateMedia({ reducedMotion: "reduce" });
		await expect.poll(() => reel.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
		await expect(cloneRoll).toBeHidden();
	});

	test("uses coffee cup cursor in light theme, howling wolf in dark theme, and preserves disco cursor", async ({ page }) => {
		for (const assetPath of ["/assets/cursors/coffee-cup.svg", "/assets/cursors/howling-wolf.svg"]) {
			const response = await page.request.get(assetPath);
			expect(response.status()).toBe(200);
			expect(response.headers()["content-type"]).toContain("image/svg+xml");
			const svg = await response.text();
			expect(svg).toContain("<svg");
			expect(svg).toContain('width="32"');
			expect(svg).toContain('height="32"');
		}

		const toggle = page.locator("#theme-toggle");

		const getCursors = () =>
			page.evaluate(() => ({
				root: getComputedStyle(document.documentElement).cursor,
				toggle: getComputedStyle(document.querySelector("#theme-toggle")).cursor,
				link: getComputedStyle(document.querySelector("#sidebar a")).cursor
			}));

		// Light theme (default): coffee cup cursor
		const lightCursors = await getCursors();
		expect(lightCursors.root).toContain("coffee-cup.svg");
		expect(lightCursors.root.endsWith("auto")).toBe(true);
		expect(lightCursors.toggle).toContain("coffee-cup.svg");
		expect(lightCursors.toggle.endsWith("pointer")).toBe(true);
		expect(lightCursors.link).toContain("coffee-cup.svg");
		expect(lightCursors.link.endsWith("pointer")).toBe(true);

		// Dark theme: howling wolf cursor
		await toggle.click();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
		const darkCursors = await getCursors();
		expect(darkCursors.root).toContain("howling-wolf.svg");
		expect(darkCursors.root.endsWith("auto")).toBe(true);
		expect(darkCursors.toggle).toContain("howling-wolf.svg");
		expect(darkCursors.toggle.endsWith("pointer")).toBe(true);
		expect(darkCursors.link).toContain("howling-wolf.svg");
		expect(darkCursors.link.endsWith("pointer")).toBe(true);

		// Disco theme: preserves tropical drink data URI cursor
		await toggle.click();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "disco");
		const discoCursors = await getCursors();
		expect(discoCursors.root).toContain("%F0%9F%8D%B9");
		expect(discoCursors.root.endsWith("auto")).toBe(true);
		expect(discoCursors.toggle).toContain("%F0%9F%8D%B9");
		expect(discoCursors.toggle.endsWith("pointer")).toBe(true);
		expect(discoCursors.link).toContain("%F0%9F%8D%B9");
		expect(discoCursors.link.endsWith("pointer")).toBe(true);

		// Back to Light theme: returns to coffee cup cursor
		await toggle.click();
		await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
		const returnedLightCursors = await getCursors();
		expect(returnedLightCursors.root).toContain("coffee-cup.svg");
		expect(returnedLightCursors.toggle).toContain("coffee-cup.svg");
		expect(returnedLightCursors.link).toContain("coffee-cup.svg");
	});

	test("cycles Light -> Dark -> Disco -> Light and persists across reload", async ({ page }) => {
		const toggle = page.locator("#theme-toggle");
		const html = page.locator("html");

		await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "light");
		await expect(page.locator("#disco-player")).toBeHidden();

		await toggle.click();
		await expect(html).toHaveAttribute("data-theme", "dark");
		await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "dark");

		await toggle.click();
		await expect(html).toHaveAttribute("data-theme", "disco");
		await expect(page.locator("#disco-player")).toBeVisible();

		await page.reload();
		await expect(html).toHaveAttribute("data-theme", "disco");
		await expect(page.locator("#disco-player")).toBeVisible();

		await toggle.click();
		await expect(html).not.toHaveAttribute("data-theme", /.+/);
		await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "light");
		await expect(page.locator("#disco-player")).toBeHidden();
	});

	test("volume slider supports click-to-set, drag, and preserves 0%", async ({ page }) => {
		await page.locator("#theme-toggle").click();
		await page.locator("#theme-toggle").click();
		await expect(page.locator("#disco-player")).toBeVisible();

		const slider = page.locator("#disco-volume");
		const box = await slider.boundingBox();
		expect(box).not.toBeNull();

		// Click at 25% of the slider track
		await page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
		const val25 = Number(await slider.inputValue());
		expect(val25).toBeGreaterThanOrEqual(0.22);
		expect(val25).toBeLessThanOrEqual(0.28);

		// Click at 80% of the slider track
		await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
		const val80 = Number(await slider.inputValue());
		expect(val80).toBeGreaterThanOrEqual(0.77);
		expect(val80).toBeLessThanOrEqual(0.83);

		// Drag from 80% down to 0%
		await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 6 });
		await page.mouse.move(box.x + 1, box.y + box.height / 2, { steps: 6 });
		await page.mouse.up();

		const val0 = Number(await slider.inputValue());
		expect(val0).toBeLessThanOrEqual(0.02);

		// Ensure explicit 0 stays 0 across pause/play
		await page.evaluate(() => window.discoPlayer.setVolume(0));
		expect(await slider.inputValue()).toBe("0");
		await page.locator("#disco-play").click();
		await page.locator("#disco-play").click();
		expect(await slider.inputValue()).toBe("0");
	});

	test("mute button toggles mute state, emoji, and restores previous volume", async ({ page }) => {
		await page.locator("#theme-toggle").click();
		await page.locator("#theme-toggle").click();
		await expect(page.locator("#disco-player")).toBeVisible();

		const muteBtn = page.locator("#disco-mute");
		const slider = page.locator("#disco-volume");

		await expect(muteBtn).toHaveText("🔊");
		await expect(muteBtn).toHaveAttribute("aria-pressed", "false");

		await page.evaluate(() => window.discoPlayer.setVolume(0.8));
		await muteBtn.click();
		await expect(muteBtn).toHaveText("🔇");
		await expect(muteBtn).toHaveAttribute("aria-pressed", "true");
		expect(await slider.inputValue()).toBe("0");

		await muteBtn.click();
		await expect(muteBtn).toHaveText("🔊");
		await expect(muteBtn).toHaveAttribute("aria-pressed", "false");
		expect(await slider.inputValue()).toBe("0.8");

		await page.evaluate(() => window.discoPlayer.setVolume(0));
		await expect(muteBtn).toHaveText("🔇");

		await page.evaluate(() => window.discoPlayer.setVolume(0.4));
		await expect(muteBtn).toHaveText("🔊");
	});

	test("synth radio songs auto-advance every 2 minutes while streams do not", async ({ page }) => {
		await page.clock.install();
		await page.goto("/");

		// Enter disco mode with user gesture (defaults to Pulse 102.7 FM (The Hits) stream)
		await page.locator("#theme-toggle").click();
		await page.locator("#theme-toggle").click();
		await expect(page.locator("#disco-track-title")).toHaveText("Pulse 102.7 FM (The Hits)");

		// Live stream station should not auto-skip after 2 minutes
		await page.clock.fastForward("02:00");
		await expect(page.locator("#disco-track-title")).toHaveText("Pulse 102.7 FM (The Hits)");

		// Skip backwards to Synth Disco FM
		await page.locator("#disco-prev").click();
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");

		// If headless Chrome keeps AudioContext running, verify playing; otherwise click play
		const playing = await page.evaluate(() => window.discoPlayer.isPlaying());
		if (!playing) {
			await page.locator("#disco-play").click();
		}

		await expect(page.locator("#disco-track-status")).toHaveText("Playing · Piña Colada Nights");

		// After 2 minutes -> Mirrorball Boogie
		await page.clock.fastForward("02:00");
		await expect(page.locator("#disco-track-status")).toHaveText("Playing · Mirrorball Boogie");

		// After 2 more minutes -> Midnight Velvet
		await page.clock.fastForward("02:00");
		await expect(page.locator("#disco-track-status")).toHaveText("Playing · Midnight Velvet");

		// After 2 more minutes -> wraps back to Piña Colada Nights
		await page.clock.fastForward("02:00");
		await expect(page.locator("#disco-track-status")).toHaveText("Playing · Piña Colada Nights");
	});

	test("radio station scaffolding plays configured stream, syncs volume/mute, and skips cleanly", async ({ page }) => {
		const sampleRate = 8000;
		const numSamples = 4000;
		const wav = Buffer.alloc(44 + numSamples);
		wav.write("RIFF", 0);
		wav.writeUInt32LE(36 + numSamples, 4);
		wav.write("WAVE", 8);
		wav.write("fmt ", 12);
		wav.writeUInt32LE(16, 16);
		wav.writeUInt16LE(1, 20);
		wav.writeUInt16LE(1, 22);
		wav.writeUInt32LE(sampleRate, 24);
		wav.writeUInt32LE(sampleRate, 28);
		wav.writeUInt16LE(1, 32);
		wav.writeUInt16LE(8, 34);
		wav.write("data", 36);
		wav.writeUInt32LE(numSamples, 40);
		wav.fill(128, 44);
		const silentWavUrl = "data:audio/wav;base64," + wav.toString("base64");

		await page.route("https://de1.api.radio-browser.info/json/url/test-uuid-123", (route) =>
			route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({ ok: true, url: silentWavUrl })
			})
		);

		await page.locator("#theme-toggle").click();
		await page.locator("#theme-toggle").click();
		await expect(page.locator("#disco-player")).toBeVisible();
		await expect(page.locator("#disco-track-title")).toHaveText("Pulse 102.7 FM (The Hits)");

		await page.evaluate((url) => {
			window.discoPlayer.setStations([
				{
					id: "test-club-1",
					type: "stream",
					title: "Test Club FM",
					subtitle: "Deep House",
					streamUrl: url
				},
				{
					id: "test-uuid-station",
					type: "stream",
					title: "UUID Resolved FM",
					subtitle: "API Radio",
					stationUuid: "test-uuid-123",
					streamUrl: ""
				},
				{
					id: "synth-disco-fm",
					type: "synth",
					title: "Synth Disco FM",
					subtitle: "Built-in Synth Radio"
				}
			]);
		}, silentWavUrl);

		await expect(page.locator("#disco-track-title")).toHaveText("Test Club FM");
		const alreadyPlaying = await page.evaluate(() => window.discoPlayer.isPlaying());
		if (!alreadyPlaying) {
			await page.locator("#disco-play").click();
		}
		await expect(page.locator("#disco-player")).toHaveAttribute("data-playing", "true");
		await expect(page.locator("#disco-track-status")).toHaveText("Live · Deep House");

		// Mute and unmute while stream is active
		const muteBtn = page.locator("#disco-mute");
		await muteBtn.click();
		await expect(muteBtn).toHaveText("🔇");
		await expect(page.locator("#disco-volume")).toHaveValue("0");
		await muteBtn.click();
		await expect(muteBtn).toHaveText("🔊");
		await expect(page.locator("#disco-volume")).toHaveValue("0.35");

		// Skip to UUID-only station and verify Radio Browser API resolution
		await page.locator("#disco-next").click();
		await expect(page.locator("#disco-track-title")).toHaveText("UUID Resolved FM");
		await expect(page.locator("#disco-track-status")).toHaveText("Live · API Radio");

		await page.locator("#disco-next").click();
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");

		// Pause stops cleanly
		await page.locator("#disco-play").click();
		await expect(page.locator("#disco-player")).toHaveAttribute("data-playing", "false");
	});

	test("visualizer only appears and stretches the player on Synth Disco FM", async ({ page }) => {
		await page.locator("#theme-toggle").click();
		await page.locator("#theme-toggle").click();

		const player = page.locator("#disco-player");
		const viz = page.locator(".disco-viz");

		await expect(player).toBeVisible();
		await expect(player).toHaveAttribute("data-station-type", "stream");
		await expect.poll(async () => (await viz.boundingBox())?.height ?? -1).toBe(0);
		await expect(viz).toHaveCSS("opacity", "0");

		const streamPlayerHeight = (await player.boundingBox()).height;

		// Skip to Synth Disco FM -> visualizer expands and player stretches taller
		await page.locator("#disco-prev").click();
		await expect(player).toHaveAttribute("data-station-type", "synth");
		await expect.poll(async () => (await viz.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(26);
		await expect(viz).toHaveCSS("opacity", "1");

		const synthPlayerHeight = (await player.boundingBox()).height;
		expect(synthPlayerHeight).toBeGreaterThan(streamPlayerHeight);

		// Skip back to stream station -> visualizer collapses again
		await page.locator("#disco-next").click();
		await expect(player).toHaveAttribute("data-station-type", "stream");
		await expect.poll(async () => (await viz.boundingBox())?.height ?? -1).toBe(0);
		await expect(viz).toHaveCSS("opacity", "0");
	});

	test("Vim navigation, held-key scrolling, Disco shortcuts, and ? dialog light-dismiss", async ({ page }) => {
		// Make page tall enough to reliably verify scrolling
		await page.evaluate(() => {
			document.body.style.minHeight = "4000px";
		});

		await page.keyboard.press("j");
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(70);

		const afterJ = await page.evaluate(() => window.scrollY);
		await page.keyboard.press("k");
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(afterJ);

		// Held j key scrolls continuously
		await page.keyboard.down("j");
		await page.waitForTimeout(350);
		await page.keyboard.up("j");
		const afterHold = await page.evaluate(() => window.scrollY);
		expect(afterHold).toBeGreaterThan(100);

		// G jumps to bottom, gg jumps back to top
		await page.keyboard.press("G");
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
		await page.keyboard.press("g");
		await page.keyboard.press("g");
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(50);

		// t cycles Light -> Dark -> Disco
		await page.keyboard.press("t");
		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
		await page.keyboard.press("t");
		await expect(page.locator("html")).toHaveAttribute("data-theme", "disco");

		// n / ] and p / [ cycle stations (and never skip songs inside Synth Disco FM)
		await expect(page.locator("#disco-track-title")).toHaveText("Pulse 102.7 FM (The Hits)");
		await page.keyboard.press("n");
		await expect(page.locator("#disco-track-title")).toHaveText("MEGATON CAFE RADIO");
		await page.keyboard.press("]");
		await expect(page.locator("#disco-track-title")).toHaveText("1940s Radio HS - Pumpkin FM");
		await page.keyboard.press("n");
		await expect(page.locator("#disco-track-title")).toHaveText("Pal Nostalji");
		await page.keyboard.press("]");
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");
		expect(await page.evaluate(() => window.discoPlayer.getSynthTrackTitle())).toBe("Piña Colada Nights");
		await page.keyboard.press("n");
		await expect(page.locator("#disco-track-title")).toHaveText("Pulse 102.7 FM (The Hits)");
		expect(await page.evaluate(() => window.discoPlayer.getSynthTrackTitle())).toBe("Piña Colada Nights");
		await page.keyboard.press("p");
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");
		await page.keyboard.press("[");
		await expect(page.locator("#disco-track-title")).toHaveText("Pal Nostalji");
		expect(await page.evaluate(() => window.discoPlayer.getSynthTrackTitle())).toBe("Piña Colada Nights");

		// ? opens native dialog; Escape closes dialog without exiting Disco Mode
		await page.keyboard.press("?");
		const dialog = page.locator("#shortcuts-dialog");
		await expect(dialog).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(dialog).toBeHidden();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "disco");

		// Backdrop click light-dismisses dialog
		await page.keyboard.press("?");
		await expect(dialog).toBeVisible();
		await page.mouse.click(8, 8);
		await expect(dialog).toBeHidden();

		// Escape outside dialog exits Disco Mode
		await page.keyboard.press("Escape");
		await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
	});

	test("speech-to-text toggle is visually hidden until focused, disables shortcuts, and persists", async ({ page }) => {
		const a11yToggle = page.getByRole("button", { name: "Disable keyboard shortcuts" });
		await expect(a11yToggle).toBeAttached();

		// Visually clipped by default for normal mouse users
		const boxUnfocused = await a11yToggle.boundingBox();
		expect(boxUnfocused).not.toBeNull();
		expect(boxUnfocused.width).toBeLessThanOrEqual(2);
		expect(boxUnfocused.height).toBeLessThanOrEqual(2);

		// First Tab reveals it cleanly
		await page.keyboard.press("Tab");
		await expect(a11yToggle).toBeFocused();
		const boxFocused = await a11yToggle.boundingBox();
		expect(boxFocused).not.toBeNull();
		expect(boxFocused.width).toBeGreaterThan(100);
		expect(boxFocused.height).toBeGreaterThan(20);

		// Disable shortcuts
		await a11yToggle.click();
		const enableBtn = page.getByRole("button", { name: "Enable keyboard shortcuts" });
		await expect(enableBtn).toBeAttached();

		// Single-key shortcuts are suppressed
		await page.keyboard.press("t");
		await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
		await page.keyboard.press("?");
		await expect(page.locator("#shortcuts-dialog")).toBeHidden();

		// Persists across reload
		await page.reload();
		await expect(page.getByRole("button", { name: "Enable keyboard shortcuts" })).toBeAttached();
		await page.keyboard.press("t");
		await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);

		// Re-enable via Tab + Enter (keyboard/assistive-tech flow) and verify shortcuts work again
		await page.keyboard.press("Tab");
		await expect(page.getByRole("button", { name: "Enable keyboard shortcuts" })).toBeFocused();
		await page.keyboard.press("Enter");
		await page.keyboard.press("t");
		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

		// Checkbox inside ? dialog stays in sync
		await page.keyboard.press("?");
		const checkbox = page.locator("#shortcuts-enabled-checkbox");
		await expect(checkbox).toBeChecked();
		await checkbox.uncheck();
		await expect(page.getByRole("button", { name: "Enable keyboard shortcuts" })).toBeAttached();
	});

	test("guardrails ignore keys on volume slider and modifier combos", async ({ page }) => {
		await page.keyboard.press("t");
		await page.keyboard.press("t");
		await expect(page.locator("html")).toHaveAttribute("data-theme", "disco");

		await page.locator("#disco-volume").focus();
		await page.keyboard.press("t");
		await page.keyboard.press("n");
		await expect(page.locator("html")).toHaveAttribute("data-theme", "disco");
		await expect(page.locator("#disco-track-title")).toHaveText("Pulse 102.7 FM (The Hits)");

		// Modifier combo does not trigger theme cycle
		await page.locator("body").click({ position: { x: 10, y: 10 } });
		await page.keyboard.press("Control+t");
		await expect(page.locator("html")).toHaveAttribute("data-theme", "disco");
	});

	test("persists continuous radio playback across internal page changes and re-runs subpage scripts", async ({ page }) => {
		const sampleRate = 8000;
		const numSamples = 4000;
		const wav = Buffer.alloc(44 + numSamples);
		wav.write("RIFF", 0);
		wav.writeUInt32LE(36 + numSamples, 4);
		wav.write("WAVE", 8);
		wav.write("fmt ", 12);
		wav.writeUInt32LE(16, 16);
		wav.writeUInt16LE(1, 20);
		wav.writeUInt16LE(1, 22);
		wav.writeUInt32LE(sampleRate, 24);
		wav.writeUInt32LE(sampleRate, 28);
		wav.writeUInt16LE(1, 32);
		wav.writeUInt16LE(8, 34);
		wav.write("data", 36);
		wav.writeUInt32LE(numSamples, 40);
		wav.fill(128, 44);
		const silentWavUrl = "data:audio/wav;base64," + wav.toString("base64");

		await page.locator("#theme-toggle").click();
		await page.locator("#theme-toggle").click();
		await expect(page.locator("#disco-player")).toBeVisible();

		await page.evaluate((url) => {
			window.__softNavMarker = "alive";
			window.discoPlayer.setStations([
				{
					id: "test-stream",
					type: "stream",
					title: "Test Stream FM",
					subtitle: "Continuous",
					streamUrl: url
				},
				{
					id: "synth-disco-fm",
					type: "synth",
					title: "Synth Disco FM",
					subtitle: "Built-in Synth Radio"
				}
			]);
		}, silentWavUrl);

		const playingNow = await page.evaluate(() => window.discoPlayer.isPlaying());
		if (!playingNow) {
			await page.locator("#disco-play").click();
		}
		await expect(page.locator("#disco-player")).toHaveAttribute("data-playing", "true");

		// Navigate Home -> Reading List
		await page.locator('#sidebar nav a[href="/reposts"]').click();
		await expect(page).toHaveTitle("Evancs — Reading List");
		expect(await page.evaluate(() => window.__softNavMarker)).toBe("alive");
		expect(await page.evaluate(() => window.discoPlayer.isPlaying())).toBe(true);
		await expect(page.locator("#disco-player")).toHaveAttribute("data-playing", "true");

		// Navigate Reading List -> Blogroll (verifies blogroll.js re-executes)
		await page.locator('#sidebar nav a[href="/blogroll"]').click();
		await expect(page).toHaveTitle("Evancs — Blogroll");
		await expect(page.locator("#blogroll-page h1")).toHaveText("Blogroll");
		await expect(page.locator("#blogroll-status")).toContainText("Showing");
		expect(await page.evaluate(() => window.__softNavMarker)).toBe("alive");
		expect(await page.evaluate(() => window.discoPlayer.isPlaying())).toBe(true);

		// Navigate Blogroll -> Credits (verifies credits.js re-executes)
		await page.locator('#footer a[href="/credits/"]').click();
		await expect(page).toHaveTitle("Evancs — Credits");
		await expect(page.locator("#credits-controls")).toBeVisible();
		expect(await page.evaluate(() => window.__softNavMarker)).toBe("alive");
		expect(await page.evaluate(() => window.discoPlayer.isPlaying())).toBe(true);

		// Browser Back -> Blogroll
		await page.goBack();
		await expect(page).toHaveTitle("Evancs — Blogroll");
		expect(await page.evaluate(() => window.__softNavMarker)).toBe("alive");
		expect(await page.evaluate(() => window.discoPlayer.isPlaying())).toBe(true);

		// Vim g h -> Home
		await page.keyboard.press("g");
		await page.keyboard.press("h");
		await expect(page).toHaveTitle("Evancs — Home");
		expect(await page.evaluate(() => window.__softNavMarker)).toBe("alive");
		expect(await page.evaluate(() => window.discoPlayer.isPlaying())).toBe(true);

		// Switch to Synth Disco FM and navigate to About
		await page.locator("#disco-next").click();
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");
		await page.locator('#sidebar nav a[href="/about"]').click();
		await expect(page).toHaveTitle("Evancs — About");
		expect(await page.evaluate(() => window.__softNavMarker)).toBe("alive");
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");
		await expect(page.locator("#disco-player")).toHaveAttribute("data-playing", "true");
	});

	test("persists selected station and volume across full page reload", async ({ page }) => {
		await page.locator("#theme-toggle").click();
		await page.locator("#theme-toggle").click();
		await expect(page.locator("#disco-player")).toBeVisible();

		await page.locator("#disco-prev").click();
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");
		await page.evaluate(() => window.discoPlayer.setVolume(0.65));
		await expect(page.locator("#disco-volume")).toHaveValue("0.65");

		await page.reload();
		await expect(page.locator("#disco-player")).toBeVisible();
		await expect(page.locator("#disco-track-title")).toHaveText("Synth Disco FM");
		await expect(page.locator("#disco-volume")).toHaveValue("0.65");
		await expect(page.locator("#disco-player")).toHaveAttribute("data-playing", "false");
	});
});
