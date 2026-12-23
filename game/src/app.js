import { BOTS, botById, runDuel, runLeague, compareVersions, makeBotVersion, exportDuelLogJson, importDuelLogJson } from './engine.js';

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get('shot') || 'arena',
  seed: params.get('seed') || '42',
  botA: 'marge', botB: 'taktik',
  step: Number(params.get('step') ?? 7), playing: false, timer: null,
  versionX: 0.3, versionY: 0.65, imported: null,
};
const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function duel() { return runDuel(state.seed, botById(state.botA), botById(state.botB)); }
// Flatten both legs into A/B perspective rows for stepping.
function flatRows(log) {
  const rows = [];
  log.legs.forEach((leg, li) => leg.forEach((r) => {
    const aSeat = li === 0 ? 0 : 1;
    rows.push({ ...r, legNo: li + 1, bidA: r.bids[aSeat], bidB: r.bids[1 - aSeat],
      capA: r.capacityAfter[aSeat], capB: r.capacityAfter[1 - aSeat],
      winSide: r.winner === -1 ? null : r.winner === aSeat ? 'a' : 'b' });
  }));
  let sa = 0, sb = 0;
  rows.forEach((r) => { if (r.winSide === 'a') sa += r.profit; if (r.winSide === 'b') sb += r.profit; r.runA = sa; r.runB = sb; });
  return rows;
}
function botOptions(sel) {
  return BOTS.map((b) => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${b.name} — ${b.tag}</option>`).join('');
}
function controls() {
  return `<div class="controls">
    <label>Bot A<select id="botA">${botOptions(state.botA)}</select></label>
    <label>Bot B<select id="botB">${botOptions(state.botB)}</select></label>
    <label>Seed<input id="seed" value="${esc(state.seed)}" size="8"></label>
    <button class="act" id="play">${state.playing ? '❚❚ Pause' : '▶ Play duel'}</button>
    <button class="ghost" id="back">← Step back</button>
    <button class="ghost" id="fwd">Step forward →</button>
    <button class="ghost" id="restart">Restart</button></div>`;
}
function botCard(bot, bid, cap, score, isWin, side) {
  return `<section class="card ${isWin ? 'win' : ''}">
    <div class="tag">Seat ${side} · ${bot.tag}</div>
    <div class="botname" style="color:${bot.color}">${bot.name}</div>
    <div class="bid">${bid === null ? 'PASS' : bid}<small> ${bid === null ? '' : 'pts bid'}</small></div>
    <div class="stat"><span>capacity left</span><b>${cap} / 24</b></div>
    <div class="meter"><i style="width:${cap / 24 * 100}%;background:${bot.color}"></i></div>
    <div class="stat"><span>running score</span><b>${score}</b></div>
    <p class="sub">${bot.blurb}</p></section>`;
}
function tape(rows, cur) {
  return `<div class="tape">${rows.map((r, i) =>
    `<div class="cell ${i === cur ? 'cur' : i > cur ? 'dim' : ''}" data-step="${i}" title="leg ${r.legNo} order ${r.index + 1}"
      style="background:${r.winSide === 'a' ? '#7a5216' : r.winSide === 'b' ? '#14524a' : '#22314a'}">${r.size}</div>`).join('')}</div>
    <div class="sub">Order tape: leg 1 (1–30) then leg 2, seats swapped (31–60). Cell = capacity needed; amber = A won, teal = B won. Click any cell to jump.</div>`;
}
function chart(rows, cur, a, b) {
  const max = Math.max(10, ...rows.map((r) => Math.max(r.runA, r.runB)));
  const pts = (key) => rows.slice(0, cur + 1).map((r, i) => `${i / 59 * 1180 + 10},${110 - r[key] / max * 95}`).join(' ');
  return `<svg viewBox="0 0 1200 120" style="width:100%;height:120px;background:#0a101b;border:1px solid var(--line);border-radius:10px">
    <polyline points="${pts('runA')}" fill="none" stroke="${a.color}" stroke-width="3"/>
    <polyline points="${pts('runB')}" fill="none" stroke="${b.color}" stroke-width="3"/>
    <text x="14" y="20" fill="${a.color}" font-size="15">${a.name} cumulative</text>
    <text x="14" y="40" fill="${b.color}" font-size="15">${b.name} cumulative</text></svg>`;
}
function renderArena(replayMode) {
  const log = state.imported || duel();
  const rows = flatRows(log);
  state.step = Math.max(0, Math.min(59, state.step));
  const r = rows[state.step];
  const a = botById(log.botA), b = botById(log.botB);
  document.getElementById('headSeed').textContent = log.seed;
  document.getElementById('headHash').textContent = log.hash;
  app.innerHTML = `${replayMode
    ? `<h2>Replay — every order, move by move</h2>
       <div class="bigseed">seed ${esc(log.seed)} · #${log.hash}</div>
       <p class="sub">Same seed + same bots ⇒ identical log, hash-verified. Final: ${a.name} ${log.totals.a} — ${log.totals.b} ${b.name} (${log.winner === 'draw' ? 'draw' : 'winner ' + (log.winner === 'a' ? a.name : b.name)}).</p>${controls()}`
    : `<h2>Live duel — sealed bids, revealed</h2>${controls()}`}
    <div class="duel">
      ${botCard(a, r.bidA, r.capA, r.runA, r.winSide === 'a', 'A')}
      <section class="card order">
        <div class="tag">Leg ${r.legNo} · order ${r.index + 1} / 30 · step ${state.step + 1} / 60</div>
        <div class="big">${r.size} units</div>
        <div class="stat"><span>price ceiling</span><b>${r.ceiling}</b></div>
        <div class="stat"><span>cost (3/unit)</span><b>${r.cost}</b></div>
        <div class="stat"><span>winner banks</span><b>${r.winner === -1 ? '—' : '+' + r.profit}</b></div>
        <p class="sub">Seed <b>${esc(log.seed)}</b> · log hash <b>#${log.hash}</b></p>
      </section>
      ${botCard(b, r.bidB, r.capB, r.runB, r.winSide === 'b', 'B')}
    </div>
    ${tape(rows, state.step)}
    <p class="why"><b>Why:</b> ${esc(r.why)}</p>
    ${chart(rows, state.step, a, b)}`;
  wireControls();
}
function wireControls() {
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  const sel = (id, key) => { const el = document.getElementById(id); if (el) el.onchange = () => { state[key] = el.value; state.imported = null; state.step = 0; render(); }; };
  sel('botA', 'botA'); sel('botB', 'botB');
  const seed = document.getElementById('seed');
  if (seed) seed.onchange = () => { state.seed = seed.value || '42'; state.imported = null; state.step = 0; render(); };
  on('fwd', () => { state.step = Math.min(59, state.step + 1); render(); });
  on('back', () => { state.step = Math.max(0, state.step - 1); render(); });
  on('restart', () => { state.step = 0; render(); });
  on('play', () => {
    state.playing = !state.playing;
    clearInterval(state.timer);
    if (state.playing) state.timer = setInterval(() => {
      if (state.step >= 59) { state.playing = false; clearInterval(state.timer); }
      else state.step++;
      render();
    }, 650);
    render();
  });
  document.querySelectorAll('.cell').forEach((c) => c.onclick = () => { state.step = Number(c.dataset.step); render(); });
}
function renderLeague() {
  const rows = runLeague(state.seed);
  const maxPts = Math.max(...rows.map((r) => r.points));
  app.innerHTML = `<h2>Leaderboard — round-robin, both seat orders</h2>
    <p class="sub">Every pair duels on seed family “${esc(state.seed)}-…”; 3 pts per win, 1 per draw. Each duel already plays both seat orders.</p>
    <table><tr><th>#</th><th>Bot</th><th>Style</th><th>P</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th></th><th>Avg score</th></tr>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b style="color:${r.bot.color}">${r.bot.name}</b></td><td>${r.bot.tag}</td>
      <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td><b>${r.points}</b></td>
      <td style="width:220px"><div class="bar"><i style="width:${r.points / maxPts * 100}%"></i></div></td>
      <td>${(r.scored / r.played).toFixed(1)}</td></tr>`).join('')}</table>
    <div class="grid2" style="margin-top:14px">${BOTS.map((b) => `<section class="card"><b style="color:${b.color}">${b.name}</b> <span class="tag">${b.tag}</span><p class="sub">${b.blurb}</p></section>`).join('')}</div>`;
}
function renderVersion() {
  const cmp = compareVersions(state.seed, makeBotVersion('taktik', state.versionX), makeBotVersion('taktik', state.versionY), ['sprint', 'marge', 'sniper']);
  app.innerHTML = `<h2>Version lab — same opponents, same seeds</h2>
    <p class="sub">Taktik aggression X vs Y against Sprint, Marge and Sniper on seed ${esc(state.seed)}. Only the pricing knob changes; the tasks are identical.</p>
    <div class="grid2">
      <section class="card"><div class="tag">Version X · aggression ${state.versionX.toFixed(2)}</div>
        <div class="bid">${cmp.totalX}<small> total pts</small></div>
        <input type="range" id="vx" min="0.05" max="0.95" step="0.05" value="${state.versionX}"></section>
      <section class="card win"><div class="tag">Version Y · aggression ${state.versionY.toFixed(2)}</div>
        <div class="bid">${cmp.totalY}<small> total pts</small></div>
        <input type="range" id="vy" min="0.05" max="0.95" step="0.05" value="${state.versionY}"></section>
    </div>
    <p class="why">Δ Y − X = <b>${cmp.totalY - cmp.totalX >= 0 ? '+' : ''}${cmp.totalY - cmp.totalX}</b> points · ${cmp.changed.length} orders changed bid or winner.
    Per opponent: ${cmp.runs.map((r) => `${r.opponent.name} X ${r.x.totals.a} / Y ${r.y.totals.a}`).join(' · ')}</p>
    <div class="changed"><table><tr><th>Opponent</th><th>Leg</th><th>Order</th><th>X bid</th><th>Y bid</th><th>X won</th><th>Y won</th></tr>
    ${cmp.changed.slice(0, 18).map((c) => `<tr><td>${c.opponent}</td><td>${c.leg}</td><td>${c.index + 1}</td><td>${c.xBid ?? 'PASS'}</td><td>${c.yBid ?? 'PASS'}</td><td>${c.xWin ? '✓' : '—'}</td><td>${c.yWin ? '✓' : '—'}</td></tr>`).join('')}
    </table></div>`;
  document.getElementById('vx').oninput = (e) => { state.versionX = Number(e.target.value); renderVersion(); };
  document.getElementById('vy').oninput = (e) => { state.versionY = Number(e.target.value); renderVersion(); };
}
function renderDev() {
  const log = duel();
  app.innerHTML = `<h2>Developer page — write a bot, ship a log</h2>
    <div class="grid2">
      <section class="card"><b>Bot interface</b>
      <pre>// A bot is a JS function. It sees only
// its own side of the sealed bid.
export function myBot(state) {
  // state: { orderIndex, ordersLeft, size,
  //   ceiling, cost, capacityLeft,
  //   opponentCapacityLeft, score,
  //   opponentScore, leg, seat, seed }
  if (state.size &gt; state.capacityLeft) return null; // pass
  return state.cost + 2; // integer bid,
  // valid iff cost &lt; bid &lt;= ceiling
}
// Register it in BOTS in src/engine.js
// with { id, name, tag, color, blurb, bid }.
// Determinism rule: derive any randomness
// from state.seed — never Math.random().</pre></section>
      <section class="card"><b>Duel log export / import (JSON, hash-verified)</b>
        <textarea id="logbox">${esc(exportDuelLogJson(log))}</textarea>
        <div class="controls" style="margin-top:10px">
          <button class="act" id="download">Download log</button>
          <button class="ghost" id="import">Import &amp; replay</button>
          <span class="sub" id="devmsg">seed ${esc(log.seed)} · #${log.hash}</span></div></section>
    </div>`;
  document.getElementById('download').onclick = () => {
    const blob = new Blob([document.getElementById('logbox').value], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-${log.seed}-${log.hash}.json`; a.click();
  };
  document.getElementById('import').onclick = () => {
    try {
      state.imported = importDuelLogJson(document.getElementById('logbox').value);
      state.screen = 'replay'; state.step = 0; syncTabs(); render();
    } catch (err) { document.getElementById('devmsg').textContent = err.message; }
  };
}
function syncTabs() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.screen === state.screen));
}
function render() {
  syncTabs();
  if (state.screen === 'arena') renderArena(false);
  else if (state.screen === 'replay') renderArena(true);
  else if (state.screen === 'league') renderLeague();
  else if (state.screen === 'version') renderVersion();
  else renderDev();
}
document.querySelectorAll('#tabs button').forEach((b) => b.onclick = () => { state.screen = b.dataset.screen; render(); });
render();
