// Screenshot the Token Radar dashboard at 1440x900.
//
//   node scripts/shots.mjs [--input <snapshot>] [--out <dir>]
//
// Builds the board into <out> with main.ts, serves it over a local HTTP
// server (the page fetches ../board.json, which needs real HTTP), and
// captures three views: the board, a protocol's detail drawer, and the
// board filtered to the Lending category. Files land in screenshots/.

import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("/home/hatch/workspace/tools/playwright-cli/node_modules/playwright");

const repoDir = resolve(join(fileURLToPath(import.meta.url), "..", ".."));
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = argv.indexOf(name);
  if (at >= 0 && at + 1 < argv.length) return argv[at + 1];
  return fallback;
};

const input = resolve(
  flag(
    "--input",
    "/home/hatch/workspace/makefun/token-radar-01-kit-dl/unpack/token-radar-01-kit/input/snapshot.json",
  ),
);
const outDir = resolve(flag("--out", join(repoDir, "out")));
const shotsDir = join(repoDir, "screenshots");

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};

function build() {
  mkdirSync(outDir, { recursive: true });
  const run = spawnSync(
    process.execPath,
    ["main.ts", "--input", input, "--output", outDir, "--repo", repoDir],
    { cwd: repoDir, stdio: "inherit" },
  );
  if (run.status !== 0) {
    console.error("shots: main.ts failed");
    process.exit(1);
  }
}

function serve() {
  return new Promise((resolveServer) => {
    const server = createServer(async (req, res) => {
      try {
        const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
        const path = join(outDir, url === "/" ? "dashboard/index.html" : url);
        if (!path.startsWith(outDir) || !existsSync(path)) {
          res.writeHead(404);
          res.end("not found");
          return;
        }
        const body = await readFile(path);
        res.writeHead(200, {
          "content-type": MIME[extname(path)] ?? "application/octet-stream",
        });
        res.end(body);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.listen(0, "127.0.0.1", () => {
      resolveServer({ server, port: server.address().port });
    });
  });
}

async function main() {
  build();
  const { server, port } = await serve();
  const base = `http://127.0.0.1:${port}`;
  mkdirSync(shotsDir, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("pageerror", (err) => console.error("page error:", String(err)));
    page.on("console", (msg) => {
      if (msg.type() === "error") console.error("console error:", msg.text());
    });

    await page.goto(base + "/dashboard/index.html", { waitUntil: "networkidle" });
    await page.waitForSelector("#rows tr", { timeout: 15000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shotsDir, "1-board.png") });
    console.log("shots: 1-board.png");

    await page.click("#rows tr:first-child");
    await page.waitForSelector("#drawer:not([hidden])", { timeout: 8000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shotsDir, "2-detail.png") });
    console.log("shots: 2-detail.png");

    await page.keyboard.press("Escape");
    await page.selectOption("#catFilter", "Lending");
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shotsDir, "3-filtered.png") });
    console.log("shots: 3-filtered.png");
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error("shots:", err);
  process.exit(1);
});
