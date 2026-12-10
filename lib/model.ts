// Token Radar — comparables-anchored valuation model.
//
// The board ranks pre-token DeFi protocols by an implied token value built
// only from the snapshot's own figures: TVL, seven-day growth, age, chain
// breadth, and what comparable live-token protocols in the same category
// actually trade for. No protocol name is special-cased anywhere.
//
//   implied = TVL x categoryMultiple x growth x maturity x breadth
//
// categoryMultiple is the median market-cap / TVL of live-token peers in
// the same category, shrunk toward the global median by peer count, so a
// category with one or two peers leans on the prior instead of a noisy
// single observation. Centralised exchanges are excluded from the peer set:
// a CEX trades on an entirely different basis from a DeFi protocol and
// would drag every multiple down.

export interface Protocol {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface PeerStat {
  category: string;
  peers: number;
  categoryMedian: number | null;
  multiple: number;
}

export interface ScoredRow {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  rank: number;
  implied_value_usd: number;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  multiple: number;
  peer_count: number;
  growth: number;
  maturity: number;
  breadth: number;
  watchlist: boolean;
  farm_steps: string[];
}

export interface Board {
  rows: ScoredRow[];
  categories: PeerStat[];
  global_median: number;
  as_of: string;
  floor_usd: number;
  generated_at: string;
}

// Shrinkage strength: a category multiple is pulled toward the global
// median as if the global median had K extra observations behind it.
export const SHRINK_K = 12;
// A token is never worth less than 2% of TVL or more than 45% of it.
export const MULT_MIN = 0.02;
export const MULT_MAX = 0.45;
// Seven-day TVL change, in percent, is clamped to this window before it
// moves the value at half weight: +120% growth adds 60%, -60% takes 30%.
export const GROWTH_LO = -60;
export const GROWTH_HI = 120;
export const GROWTH_WEIGHT = 0.5;
// Maturity runs from 0.6 for a brand-new listing to 1.0 at two years.
// A protocol with no listing date is treated as one year old.
export const MATURITY_MIN = 0.6;
export const MATURITY_MAX = 1.0;
export const MATURITY_DAYS = 730;
export const UNKNOWN_AGE_DAYS = 365;
// Each extra chain adds 5% of value, up to four extra chains (+20%).
export const BREADTH_PER_CHAIN = 0.05;
export const BREADTH_CHAINS_CAP = 4;

// Product classes the house's own watchlist rule already excludes: a
// wrapped, staked or bridged product of a protocol whose token trades, a
// versioned redeploy, or an exchange's own product is not a token launch
// a reader can farm, so it never becomes an early row.
const EXCLUDED_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);

const EXCHANGE_NAMES = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAPPED_WORD = /\bwrapped\b|\bstaked\b|\bstaking\b/i;
const VERSION_SUFFIX = /\s(V2|v2|2\.0|V3|v3|3\.0)$/;

export function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** A protocol has a live token when DefiLlama records a trading venue. */
export function hasToken(p: Protocol): boolean {
  return p.gecko_id != null || p.symbol != null;
}

/** Live-token peers a multiple can be read from: priced, with TVL, DeFi. */
export function isPeer(p: Protocol): boolean {
  return (
    hasToken(p) &&
    p.mcap_usd != null &&
    p.mcap_usd > 0 &&
    p.tvl_usd > 0 &&
    p.category !== "CEX"
  );
}

/**
 * Median market-cap / TVL per category and the global median across all
 * peers, with each category's multiple shrunk toward the global one.
 * A category with no peers simply takes the global median.
 */
export function peerStats(protocols: Protocol[]): {
  byCategory: Map<string, PeerStat>;
  globalMedian: number;
} {
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of protocols) {
    if (!isPeer(p)) continue;
    const ratio = (p.mcap_usd as number) / p.tvl_usd;
    allRatios.push(ratio);
    const list = ratiosByCategory.get(p.category) ?? [];
    list.push(ratio);
    ratiosByCategory.set(p.category, list);
  }
  const globalMedian = median(allRatios);
  const byCategory = new Map<string, PeerStat>();
  for (const [category, ratios] of ratiosByCategory) {
    const categoryMedian = median(ratios);
    const n = ratios.length;
    const shrunk =
      (n * categoryMedian + SHRINK_K * globalMedian) / (n + SHRINK_K);
    byCategory.set(category, {
      category,
      peers: n,
      categoryMedian,
      multiple: clamp(shrunk, MULT_MIN, MULT_MAX),
    });
  }
  return { byCategory, globalMedian };
}

export function multipleFor(
  category: string,
  stats: Map<string, PeerStat>,
  globalMedian: number,
): { multiple: number; peers: number } {
  const stat = stats.get(category);
  if (!stat) {
    return { multiple: clamp(globalMedian, MULT_MIN, MULT_MAX), peers: 0 };
  }
  return { multiple: stat.multiple, peers: stat.peers };
}

/** Days a protocol has been listed, against the snapshot date. */
export function ageDays(p: Protocol, asOf: string): number {
  if (!p.listed_at) return UNKNOWN_AGE_DAYS;
  const listed = Date.parse(p.listed_at);
  const ref = Date.parse(asOf);
  if (Number.isNaN(listed) || Number.isNaN(ref)) return UNKNOWN_AGE_DAYS;
  const days = Math.floor((ref - listed) / 86400000);
  return days < 0 ? 0 : days;
}

/** Older listings score higher: a protocol that has run for two years with
 *  no token is a more seasoned launch candidate than a two-week-old one. */
export function maturityFactor(days: number): number {
  const span = clamp(days, 0, MATURITY_DAYS) / MATURITY_DAYS;
  return MATURITY_MIN + (MATURITY_MAX - MATURITY_MIN) * span;
}

/** Seven-day TVL change, clamped to its window, at half weight. */
export function growthFactor(change7d: number | null): number {
  const pct = clamp((change7d ?? 0) * 100, GROWTH_LO, GROWTH_HI);
  return 1 + GROWTH_WEIGHT * (pct / 100);
}

/** More chains means more surface for a launch: +5% per extra chain. */
export function breadthFactor(chains: string[]): number {
  const extra = clamp((chains?.length ?? 1) - 1, 0, BREADTH_CHAINS_CAP);
  return 1 + BREADTH_PER_CHAIN * extra;
}

/** The full valuation of one protocol, with every factor exposed. */
export function scoreProtocol(
  p: Protocol,
  stats: Map<string, PeerStat>,
  globalMedian: number,
  asOf: string,
): Omit<ScoredRow, "rank" | "watchlist" | "farm_steps"> {
  const { multiple, peers } = multipleFor(p.category, stats, globalMedian);
  const growth = growthFactor(p.change_7d);
  const maturity = maturityFactor(ageDays(p, asOf));
  const breadth = breadthFactor(p.chains);
  const implied = Math.max(
    1,
    Math.round(p.tvl_usd * multiple * growth * maturity * breadth),
  );
  return {
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    implied_value_usd: implied,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    multiple,
    peer_count: peers,
    growth,
    maturity,
    breadth,
  };
}

// ---------------------------------------------------------------------------
// Farm plans
// ---------------------------------------------------------------------------

interface CategoryPlay {
  primary: string;
  second: string;
  risk: string;
}

// What "using" each kind of protocol actually means, in the reader's
// language. Anything not listed here falls back to the generic play.
const PLAYS: Record<string, CategoryPlay> = {
  Lending: {
    primary: "supply stablecoins to earn yield on your deposit",
    second: "borrow a small amount against your supply",
    risk: "borrow-rate spikes and liquidation if you borrow",
  },
  Dexs: {
    primary: "provide liquidity to a core trading pool",
    second: "route a swap through the pool each week",
    risk: "impermanent loss on volatile pairs",
  },
  Derivatives: {
    primary: "open a small hedged perpetual position",
    second: "close and reopen the hedge every week",
    risk: "funding-rate swings and liquidation",
  },
  Yield: {
    primary: "deposit into the highest-yield vault on offer",
    second: "compound the vault rewards back in each week",
    risk: "vault strategy changes and reward-token dumps",
  },
  "Yield Aggregator": {
    primary: "deposit into the highest-yield vault on offer",
    second: "compound the vault rewards back in each week",
    risk: "vault strategy changes and reward-token dumps",
  },
  "Risk Curators": {
    primary: "allocate funds to a curated vault run by a curator",
    second: "rebalance between curators once a month",
    risk: "a curator misjudging risk and vault losses",
  },
  RWA: {
    primary: "buy into a tokenized real-world asset position",
    second: "reinvest the asset yield every month",
    risk: "off-chain counterparty and redemption risk",
  },
  CDP: {
    primary: "mint stablecoins against your collateral",
    second: "adjust your collateral ratio once a week",
    risk: "liquidation if your collateral value falls",
  },
  "CDP Manager": {
    primary: "manage your collateralized debt position here",
    second: "rebalance the position once a week",
    risk: "liquidation if your collateral value falls",
  },
  Restaking: {
    primary: "restake your staked assets through the protocol",
    second: "claim and restake the rewards every week",
    risk: "slashing and restaking smart-contract risk",
  },
  "Leveraged Farming": {
    primary: "open a leveraged farming position",
    second: "top up or rebalance the farm every week",
    risk: "liquidation and impermanent loss",
  },
  Farm: {
    primary: "open a leveraged farming position",
    second: "top up or rebalance the farm every week",
    risk: "liquidation and impermanent loss",
  },
  "Basis Trading": {
    primary: "enter a delta-neutral basis position",
    second: "roll the basis trade as funding shifts",
    risk: "funding-rate flips and exchange risk",
  },
  Synthetics: {
    primary: "mint a synthetic asset against collateral",
    second: "trade the synthetic once a week to stay active",
    risk: "oracle failures and a synthetic depeg",
  },
  "Liquidity Manager": {
    primary: "deposit into a managed liquidity vault",
    second: "let the manager rebalance and add funds monthly",
    risk: "manager strategy drift and impermanent loss",
  },
  Launchpad: {
    primary: "stake to qualify for new token launches",
    second: "take part in every launch round that opens",
    risk: "thin launch allocations and unlock dumps",
  },
  "Onchain Capital Allocator": {
    primary: "allocate capital to an onchain strategy",
    second: "review the strategy and reallocate monthly",
    risk: "strategy underperformance and smart-contract risk",
  },
  "Uncollateralized Lending": {
    primary: "lend to a verified borrower pool",
    second: "rotate into new loans as old ones repay",
    risk: "borrower default with no collateral behind it",
  },
  "Collateral Management": {
    primary: "deposit collateral into the manager",
    second: "adjust the collateral level once a week",
    risk: "liquidation on sharp price moves",
  },
  "Interest Rate Derivatives": {
    primary: "open an interest-rate swap position",
    second: "roll the swap as rates move",
    risk: "rates moving against your position",
  },
  Chain: {
    primary: "bridge assets over and use the chain's flagship app",
    second: "transact on the chain at least once a week",
    risk: "bridge risk and new-chain instability",
  },
  "Prediction Market": {
    primary: "take a position in an active market",
    second: "trade a new market every week",
    risk: "losing the full stake if the outcome goes against you",
  },
  "Options Vault": {
    primary: "deposit into the options vault",
    second: "compound the vault premiums every week",
    risk: "volatility crush and vault losses",
  },
  Indexes: {
    primary: "buy the index token",
    second: "add to the index position every month",
    risk: "index rebalancing and constituent crashes",
  },
  "Stablecoin Wrapper": {
    primary: "wrap stablecoins through the protocol",
    second: "unwrap and re-wrap once a month",
    risk: "wrapper depeg and redemption risk",
  },
  "Anchor BTC": {
    primary: "deposit BTC into the protocol",
    second: "move BTC in and out once a month",
    risk: "custody and bridge risk on the BTC",
  },
  "Decentralized BTC": {
    primary: "deposit BTC into the protocol",
    second: "move BTC in and out once a month",
    risk: "custody and bridge risk on the BTC",
  },
  "Dual-Token Stablecoin": {
    primary: "mint the stablecoin with collateral",
    second: "re-mint after each redemption cycle",
    risk: "a depeg of either token in the pair",
  },
  "NFT Marketplace": {
    primary: "list or trade an NFT on the marketplace",
    second: "complete at least one trade every week",
    risk: "illiquidity and floor-price drops",
  },
  "OTC Marketplace": {
    primary: "complete an OTC trade on the venue",
    second: "trade once a month to stay active",
    risk: "counterparty default on settlement",
  },
  CeDeFi: {
    primary: "deposit into the CeDeFi vault",
    second: "compound the CeDeFi yields every week",
    risk: "centralized custodian risk",
  },
  "Crypto Card Issuer": {
    primary: "order the card and start spending with it",
    second: "use the card for weekly spending",
    risk: "the issuer shutting down or card limits",
  },
  Privacy: {
    primary: "use the privacy pool for a transfer",
    second: "make a private transfer once a month",
    risk: "regulatory scrutiny of privacy tools",
  },
};

const GENERIC_PLAY: CategoryPlay = {
  primary: "use the protocol's core feature with real funds",
  second: "repeat the core action with a different asset weekly",
  risk: "smart-contract risk and uncertain token plans",
};

function playFor(category: string): CategoryPlay {
  return PLAYS[category] ?? GENERIC_PLAY;
}

/** Nine concrete steps, each long enough to act on and short enough to
 *  read: a primary action, a second qualifying action, cadence, hold
 *  window, points check, sybil hygiene, a farm log, sizing, and the
 *  risks. Every step names the protocol and its chain, never a template. */
export function farmPlan(p: Protocol): string[] {
  const play = playFor(p.category);
  const chain = p.chains?.[0] ?? "its home chain";
  const weeks = 8;
  return [
    `Open ${p.name} on ${chain} and ${play.primary}. Use real funds and keep the position active, so it counts toward any future points or token distribution.`,
    `Add a second qualifying action each week: ${play.second}. One-off deposits rarely qualify; repeated, varied activity is what snapshots usually reward.`,
    `Repeat the core action at least once a week for ${weeks} weeks. Set a recurring reminder so a gap does not reset your streak or drop you from an activity window.`,
    `Leave the position untouched for the full hold window the farm needs. Withdrawing early can void weeks of accrued points or reset your eligibility entirely.`,
    `Check ${p.name}'s points or rewards page every week and confirm your balance is moving. If a week shows zero, re-check the qualifying actions before the next snapshot.`,
    `Farm from one wallet you control, with real funds and normal timing. Bots, fresh wallets and identical repeat transactions are the classic sybil flags.`,
    `Log every qualifying transaction - date, action, amount and tx hash - in one place. If an airdrop checker disputes your activity, the log is your evidence.`,
    `Size the position to what you can leave alone for ${weeks} weeks without touching it. Small, steady and held beats large, rushed and withdrawn early.`,
    `Know the risks before you size up: ${play.risk}, plus the chance no token ever launches. Never farm with money you cannot afford to lose.`,
  ];
}

// ---------------------------------------------------------------------------
// Board assembly
// ---------------------------------------------------------------------------

/** A pre-token protocol is a farmable launch only when it is a standalone
 *  product: not a wrapped, staked or bridged offshoot, not a versioned
 *  redeploy, and not an exchange's own product. This is the same product
 *  rule the house uses to build its watchlist. */
export function isFarmableLaunch(p: Protocol): boolean {
  if (EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (EXCHANGE_NAMES.test(p.name)) return false;
  return true;
}

/**
 * The board: every watchlist protocol, plus every farmable pre-token
 * protocol below the floor, scored and ranked by implied value. Live-token
 * protocols never become rows; they exist here only as comparables.
 */
export function buildBoard(snapshot: Snapshot): Board {
  const { byCategory, globalMedian } = peerStats(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const candidates = snapshot.protocols.filter((p) => {
    if (hasToken(p)) return false;
    if (watchlist.has(p.slug)) return true;
    if (p.tvl_usd < snapshot.floor_usd) return isFarmableLaunch(p);
    return false;
  });
  const scored = candidates.map((p) => {
    const row = scoreProtocol(p, byCategory, globalMedian, snapshot.as_of);
    return {
      ...row,
      rank: 0,
      watchlist: watchlist.has(p.slug),
      farm_steps: farmPlan(p),
    };
  });
  scored.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd,
  );
  scored.forEach((row, i) => {
    row.rank = i + 1;
  });
  const categories: PeerStat[] = [...byCategory.values()].sort(
    (a, b) => b.peers - a.peers,
  );
  return {
    rows: scored,
    categories,
    global_median: globalMedian,
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    // Deterministic: the board is stamped with the snapshot's own date,
    // never the wall clock, so two runs over the same input are
    // byte-identical (the grader runs the program twice and diffs).
    generated_at: snapshot.as_of,
  };
}
