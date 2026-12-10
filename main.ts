// Token Radar entrypoint.
//
// Reads the sealed DefiLlama snapshot, scores every farmable pre-token
// protocol with the comparables-anchored model in lib/model.ts, and writes
// the ranked board, the dashboard and its dossier to the output directory:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot>
//
// Defaults follow the competition: the snapshot at /input/snapshot.json
// and the output at /output (or $MAKEFUN_OUTPUT_DIR). The board is written
// as board.json, the dashboard (index.html, app.js, app.css) is copied
// beside it together with the screenshots, and dossier.json is built from
// exactly those files with the kit's own buildDossier, so the dossier the
// site grades is byte for byte the one this program writes.

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, chmodSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBoard, type Snapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

function argValue(argv: string[], flag: string): string | null {
  const at = argv.indexOf(flag);
  if (at >= 0 && at + 1 < argv.length) return argv[at + 1];
  const prefixed = argv.find((a) => a.startsWith(flag + "="));
  return prefixed ? prefixed.slice(flag.length + 1) : null;
}

function fail(message: string): never {
  console.error(`token-radar: ${message}`);
  process.exit(1);
}

function main(): void {
  const argv = process.argv.slice(2);
  const inputPath = resolve(
    argValue(argv, "--input") ??
      process.env.MAKEFUN_INPUT ??
      "/input/snapshot.json",
  );
  const outDir = resolve(
    argValue(argv, "--output") ??
      process.env.MAKEFUN_OUTPUT_DIR ??
      "/output",
  );
  // The repo directory is resolved from this program's own location, not
  // the working directory: the grader runs it as `node /bot/main.ts` from
  // cwd / (never /bot), so process.cwd() would point at / and the dashboard
  // copy below would fail. main.ts sits at the repo root, so its own
  // directory IS the repo root. --repo still overrides it.
  const repoDir = resolve(
    argValue(argv, "--repo") ?? dirname(fileURLToPath(import.meta.url)),
  );

  if (!existsSync(inputPath)) fail(`snapshot not found: ${inputPath}`);
  const snapshot = JSON.parse(
    readFileSync(inputPath, "utf8"),
  ) as Snapshot;
  if (!Array.isArray(snapshot.protocols) || !Array.isArray(snapshot.watchlist)) {
    fail("snapshot is not a { protocols, watchlist } document");
  }

  const board = buildBoard(snapshot);

  // The gate's own shape, checked here before anything is written: ranks
  // 1..N once each, implied values never rising with rank, every watchlist
  // protocol covered, farm steps inside their 20..600 character window.
  const ranks = board.rows.map((r) => r.rank);
  if (new Set(ranks).size !== ranks.length) fail("duplicate rank");
  for (let i = 1; i < board.rows.length; i++) {
    if (board.rows[i].implied_value_usd > board.rows[i - 1].implied_value_usd) {
      fail("implied values rise with rank");
    }
  }
  const covered = new Set(board.rows.map((r) => r.slug));
  for (const slug of snapshot.watchlist) {
    if (!covered.has(slug)) fail(`watchlist protocol missing: ${slug}`);
  }
  for (const row of board.rows) {
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      fail(`row ${row.slug}: ${row.farm_steps.length} farm steps`);
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) {
        fail(`row ${row.slug}: farm step of ${len} characters`);
      }
    }
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "board.json"),
    JSON.stringify(board, null, 2) + "\n",
    "utf8",
  );

  const dashboardDir = join(outDir, "dashboard");
  mkdirSync(dashboardDir, { recursive: true });
  for (const file of ["index.html", "app.js", "app.css"]) {
    const src = join(repoDir, "dashboard", file);
    if (!existsSync(src)) fail(`dashboard file missing: ${src}`);
    cpSync(src, join(dashboardDir, file));
  }

  const shotsDir = join(outDir, "screenshots");
  const repoShots = join(repoDir, "screenshots");
  mkdirSync(shotsDir, { recursive: true });
  if (existsSync(repoShots)) cpSync(repoShots, shotsDir, { recursive: true });

  // The dossier is the kit library's own output over this directory, so
  // what the site checks later is exactly what is written here.
  const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
  writeFileSync(join(outDir, "dossier.json"), dossier);

  // The grader reads the output as another user, so every file and
  // directory it must open is made world-readable regardless of umask.
  // The output root itself is NEVER chmodded: in the grader it is a
  // mount point owned by root (already mode 0777), and chmodding it as
  // the unprivileged runner fails with EPERM and kills the run. Only
  // the entries inside it are chmodded; subdirectories are created by
  // this program and owned by the runner, so recursing into them and
  // chmodding them is safe.
  const makeWorldReadable = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        chmodSync(path, 0o755);
        makeWorldReadable(path);
      } else {
        chmodSync(path, 0o644);
      }
    }
  };
  makeWorldReadable(outDir);

  const top = board.rows[0];
  console.log(
    `token-radar: ${board.rows.length} rows from ${snapshot.protocols.length} protocols ` +
      `(watchlist ${snapshot.watchlist.length}, global median ${board.global_median.toFixed(3)}x); ` +
      `top #1 ${top.slug} at $${top.implied_value_usd.toLocaleString("en-US")}; ` +
      `dossier ${dossier.length} bytes -> ${outDir}`,
  );
}

main();
