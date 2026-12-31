import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
	shouldSoftNavigate,
	extractMetaUpdates
} = require("../../assets/js/soft-nav.js");

const ORIGIN = "https://evancs.com/";

test("shouldSoftNavigate allows same-origin HTML routes and cross-page hashes", () => {
	assert.equal(shouldSoftNavigate({ href: "/" }, ORIGIN), true);
	assert.equal(shouldSoftNavigate({ href: "/reposts" }, ORIGIN), true);
	assert.equal(shouldSoftNavigate({ href: "/reposts/" }, ORIGIN), true);
	assert.equal(shouldSoftNavigate({ href: "/2026/09/07/no-graphics-api/" }, ORIGIN), true);
	assert.equal(shouldSoftNavigate({ href: "about/" }, ORIGIN), true);
	assert.equal(shouldSoftNavigate({ href: "/about/#contact" }, ORIGIN), true);
	assert.equal(shouldSoftNavigate({ href: "https://evancs.com/blogroll/", target: "_self" }, ORIGIN), true);
});

test("shouldSoftNavigate rejects external origins, non-HTML assets, special attrs, and same-page hashes", () => {
	assert.equal(shouldSoftNavigate({ href: "https://example.com/" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "mailto:test@example.com" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "javascript:void(0)" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/feed.xml" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/blogroll.opml" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/favicon.svg" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/files/paper.pdf" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/audio/song.mp3" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/reposts/", download: true }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/reposts/", target: "_blank" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "/reposts/", noSoftNav: true }, ORIGIN), false);
	assert.equal(shouldSoftNavigate({ href: "#section" }, ORIGIN + "about/"), false);
	assert.equal(shouldSoftNavigate({ href: "/about/#section" }, ORIGIN + "about/"), false);
	assert.equal(shouldSoftNavigate({ href: "" }, ORIGIN), false);
	assert.equal(shouldSoftNavigate(null, ORIGIN), false);
});

test("extractMetaUpdates extracts title, description, and canonical", () => {
	const doc = {
		title: "Evancs — Reading List",
		querySelector(selector) {
			if (selector === 'meta[name="description"]') {
				return { getAttribute: (name) => (name === "content" ? "My reading list" : null) };
			}
			if (selector === 'link[rel="canonical"]') {
				return { getAttribute: (name) => (name === "href" ? "https://evancs.com/reposts/" : null) };
			}
			return null;
		}
	};

	assert.deepEqual(extractMetaUpdates(doc), {
		title: "Evancs — Reading List",
		description: "My reading list",
		canonical: "https://evancs.com/reposts/"
	});

	assert.deepEqual(extractMetaUpdates(null), {
		title: "",
		description: null,
		canonical: null
	});
});
