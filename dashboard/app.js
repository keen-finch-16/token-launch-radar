// Token Radar dashboard.
//
// Reads board.json (written by main.ts beside this page), renders the
// ranked board with chain and category filters, and opens a detail drawer
// per protocol that shows the full valuation breakdown and re-derives the
// row's implied value in the page, from the same factors the model stored.

const $ = (id) => document.getElementById(id);
const boardEl = $("rows");
const drawerEl = $("drawer");

let BOARD = null;

const fmtUsd = (n) => {
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(0) + "K";
  return "$" + Math.round(n);
};

const fmtPct = (frac) => {
  if (frac == null) return "—";
  const pct = frac * 100;
  const sign = pct > 0 ? "+" : "";
  return sign + pct.toFixed(1) + "%";
};

const fmtMult = (m) => m.toFixed(3) + "x";

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fillSelect(select, values) {
  for (const v of values) {
    const opt = document.createElement("option");
    opt.value = v;
    opt.textContent = v;
    select.appendChild(opt);
  }
}

function visibleRows() {
  const chain = $("chainFilter").value;
  const cat = $("catFilter").value;
  const watchOnly = $("watchOnly").checked;
  return BOARD.rows.filter((r) => {
    if (chain && !r.chains.includes(chain)) return false;
    if (cat && r.category !== cat) return false;
    if (watchOnly && !r.watchlist) return false;
    return true;
  });
}

function rowHtml(r) {
  const change = r.change_7d;
  const changeCls = change == null ? "" : change >= 0 ? "up" : "down";
  const watchTag = r.watchlist
    ? '<span class="tag watch">watchlist</span>'
    : "";
  const chainTags = r.chains
    .slice(0, 3)
    .map((c) => `<span class="tag">${esc(c)}</span>`)
    .join("");
  const extraChains =
    r.chains.length > 3 ? `<span class="tag">+${r.chains.length - 3}</span>` : "";
  return `<tr data-slug="${esc(r.slug)}">
    <td class="num">${r.rank}</td>
    <td><b>${esc(r.name)}</b><span class="slug">${esc(r.slug)}</span></td>
    <td>${esc(r.category)} ${watchTag}</td>
    <td>${chainTags}${extraChains}</td>
    <td class="num">${fmtUsd(r.tvl_usd)}</td>
    <td class="num ${changeCls}">${fmtPct(change)}</td>
    <td class="num"><b>${fmtUsd(r.implied_value_usd)}</b></td>
    <td class="num">${fmtMult(r.multiple)}</td>
  </tr>`;
}

function renderBoard() {
  const rows = visibleRows();
  boardEl.innerHTML = rows.map(rowHtml).join("");
  $("rowCount").textContent =
    rows.length + " of " + BOARD.rows.length + " rows";
  boardEl.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", () => openDetail(tr.dataset.slug, tr));
  });
}

function renderMeta() {
  const watchCount = BOARD.rows.filter((r) => r.watchlist).length;
  $("meta").innerHTML =
    "<b>" +
    BOARD.rows.length +
    "</b> launches ranked · <b>" +
    watchCount +
    "</b> watchlist · global median <b>" +
    BOARD.global_median.toFixed(3) +
    "x</b>";
  $("asOf").textContent = BOARD.as_of;
}

// The drawer re-derives the row from its stored factors, in the page,
// with the same formula the model used — so what the drawer shows is
// arithmetic on the row, not a second copy of the answer.
function recompute(r) {
  return Math.max(
    1,
    Math.round(r.tvl_usd * r.multiple * r.growth * r.maturity * r.breadth),
  );
}

function openDetail(slug, tr) {
  const r = BOARD.rows.find((x) => x.slug === slug);
  if (!r) return;
  boardEl
    .querySelectorAll("tr.selected")
    .forEach((t) => t.classList.remove("selected"));
  if (tr) tr.classList.add("selected");
  const again = recompute(r);
  const matches = again === r.implied_value_usd;
  const steps = r.farm_steps
    .map((s) => `<li>${esc(s)}</li>`)
    .join("");
  $("detail").innerHTML = `
    <h2>${esc(r.name)}</h2>
    <p class="cat">${esc(r.category)} · ${r.chains
    .map(esc)
    .join(", ")} · rank #${r.rank}${r.watchlist ? " · watchlist" : ""}</p>
    <h3>Implied value — how it is built</h3>
    <table class="factors">
      <tr><td>TVL</td><td>${fmtUsd(r.tvl_usd)}</td></tr>
      <tr><td>Category multiple (${esc(r.category)}, ${r.peer_count} live peer${
    r.peer_count === 1 ? "" : "s"
  })</td><td>${fmtMult(r.multiple)}</td></tr>
      <tr><td>Growth (7d ${fmtPct(r.change_7d)})</td><td>× ${r.growth.toFixed(3)}</td></tr>
      <tr><td>Maturity (listed ${esc(r.listed_at || "unknown")})</td><td>× ${r.maturity.toFixed(3)}</td></tr>
      <tr><td>Breadth (${r.chains.length} chain${
    r.chains.length === 1 ? "" : "s"
  })</td><td>× ${r.breadth.toFixed(3)}</td></tr>
      <tr class="total"><td>Implied value</td><td>${fmtUsd(
        r.implied_value_usd,
      )}</td></tr>
    </table>
    <p class="recheck">Recomputed in this page from the same factors: ${fmtUsd(
      again,
    )} — ${matches ? "matches the board" : "differs from the board"}.</p>
    <h3>Farm plan — 9 steps</h3>
    <ol class="steps">${steps}</ol>`;
  drawerEl.hidden = false;
}

function renderPeers() {
  const rows = (BOARD.categories || [])
    .filter((c) => c.peers > 0)
    .sort((a, b) => b.peers - a.peers)
    .slice(0, 16);
  $("peerRows").innerHTML = rows
    .map(
      (c) => `<tr><td>${esc(c.category)}</td>
        <td class="num">${c.peers}</td>
        <td class="num">${fmtMult(c.categoryMedian)}</td>
        <td class="num">${fmtMult(c.multiple)}</td></tr>`,
    )
    .join("");
}

function boot(data) {
  BOARD = data;
  const chains = [...new Set(BOARD.rows.flatMap((r) => r.chains))].sort();
  const cats = [...new Set(BOARD.rows.map((r) => r.category))].sort();
  fillSelect($("chainFilter"), chains);
  fillSelect($("catFilter"), cats);
  renderMeta();
  renderBoard();
  renderPeers();
  $("chainFilter").addEventListener("change", renderBoard);
  $("catFilter").addEventListener("change", renderBoard);
  $("watchOnly").addEventListener("change", renderBoard);
  $("drawerClose").addEventListener("click", () => {
    drawerEl.hidden = true;
    boardEl
      .querySelectorAll("tr.selected")
      .forEach((t) => t.classList.remove("selected"));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") drawerEl.hidden = true;
  });
}

fetch("../board.json")
  .then((res) => {
    if (!res.ok) throw new Error("board.json not found (" + res.status + ")");
    return res.json();
  })
  .then(boot)
  .catch((err) => {
    $("meta").textContent = "Could not load board.json: " + err.message;
  });

