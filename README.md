[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/keen-finch-16/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/keen-finch-16/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — which pre-token protocol is worth farming next

An entry for make.fun's **Build the best token launch radar** bounty
([token-radar-01](https://make.fun/bounty/token-radar-01), $1,325 in prizes).
It reads a sealed DefiLlama snapshot of every protocol, ranks the ones that
record no token by what their launch would be worth, and hands in a web
dashboard that shows the board, a detail view for every protocol and the
steps to farm it.

## What it answers

Not "which protocol has the most TVL", but "which no-token protocol is worth
farming, and what exactly do I do about it". An AI judge compares dashboards
two at a time; this one competes on coverage, on a stated value model and on
concrete farm plans.

## The model (radar-2)

Every row is scored by one function of the snapshot figures. No protocol name
is ever special-cased.

```
implied = round( tvl_usd x category_multiple
                 x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
                 x (0.6 + min(age_days, 1095) / 1095 x 0.4)
                 x min(1.2, 1 + 0.05 x min(chains - 1, 4)) )
```

- **category_multiple** — the valuation anchor. For each category, the median
  market-cap/TVL of the live-token protocols in that category, shrunk toward
  the global median (0.241x) by peer count and clamped to [0.02, 0.45]. A
  category with one or two peers cannot set a wild multiple on its own; a
  category with no live peers takes the global median. This is what the
  market already pays per dollar of TVL for the same kind of protocol.
- **growth** — the protocol's 7-day TVL change, clamped to [-60%, +120%],
  at half weight.
- **maturity** — 0.6 to 1.0 by age since first listing (unknown age: 365
  days). Older protocols with no token yet have run longer without issuing
  one.
- **breadth** — 1.00 to 1.20 for protocols live on more chains, capped
  small on purpose.

The board covers the whole watchlist (40 protocols at or above $50M TVL
with no token on record) plus **every** rankable pre-token protocol below
the floor — 226 rows in total on the 2026-11-14 snapshot — with the 24
largest live-token protocols set aside in their own view, their market caps
shown as facts, not models.

## Farm plans

Every row carries a nine-step plan generated from the protocol's own record
(category, chains, TVL, age): a fresh wallet, the category's primary action
with sized capital, a second qualifying action, a weekly cadence, a hold
window, a points-page check, sybil hygiene, a farm log, and an exit/risk
note. Steps are concrete (amounts, gas, minutes) rather than advice.

## Run it

```sh
# Node 22.18+ (this was built on Node 24). No dependencies: standard library only.
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# out/board.json, out/data.js, out/dashboard/, out/screenshots/, out/dossier.json
```

The dashboard is a static page with no network: open `out/dashboard/index.html`
in a browser. It has search, category and chain filters, sortable columns, a
live-token view with market-cap/TVL comparables, and a detail drawer per
protocol that recomputes the row's implied value in the page and checks it
against `board.json`.

To retake the three screenshots (board, detail, filtered view):

```sh
node scripts/shots.mjs out
```

## Files

- `main.ts` — entrypoint: reads the snapshot, writes the board, data, dashboard, screenshots and dossier.
- `lib/model.ts` — the radar-2 model, the board builder and the farm plans.
- `vendor/makefun-board.ts` — make.fun's dossier library, as shipped in the kit.
- `dashboard/` — the static page (index.html, app.css, app.js).
- `screenshots/` — the three dossier screenshots (1440x900).
- `scripts/shots.mjs` — the Playwright screenshot script.

## License

MIT. See [LICENSE](LICENSE).
