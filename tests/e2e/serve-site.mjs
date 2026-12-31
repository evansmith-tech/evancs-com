import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SITE_DIR = process.env.E2E_SITE_DIR || path.join(os.tmpdir(), "evancs-com-blog-e2e-site");
const PORT = 4173;
const HOST = "127.0.0.1";

fs.rmSync(SITE_DIR, { recursive: true, force: true });
execFileSync("bundle", ["exec", "jekyll", "build", "-d", SITE_DIR], {
	stdio: "inherit"
});

const MIME_TYPES = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".mjs": "application/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".woff": "font/woff",
	".ttf": "font/ttf",
	".eot": "application/vnd.ms-fontobject",
	".xml": "application/xml; charset=utf-8"
};

function resolveRequestPath(urlPath) {
	const cleanPath = decodeURIComponent((urlPath || "/").split("?")[0]);
	let candidate = path.join(SITE_DIR, cleanPath);
	if (!candidate.startsWith(SITE_DIR)) {
		return null;
	}
	if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
		candidate = path.join(candidate, "index.html");
	}
	if (!fs.existsSync(candidate) && !path.extname(candidate)) {
		const withIndex = path.join(candidate, "index.html");
		if (fs.existsSync(withIndex)) {
			candidate = withIndex;
		}
	}
	return fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : null;
}

const server = http.createServer((req, res) => {
	const filePath = resolveRequestPath(req.url);
	if (!filePath) {
		res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
		res.end("Not found");
		return;
	}
	const ext = path.extname(filePath).toLowerCase();
	res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
	fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, HOST, () => {
	console.log(`Serving fresh E2E build (${SITE_DIR}) at http://${HOST}:${PORT}`);
});
