// BotArena screens, all driven by the real duel engine (duel-engine.js):
// Arena (live duel), Replay (step a finished duel from its seed),
// Leaderboard (round-robin), Version comparison, Developer (bot
// interface + duel-log JSON export/import). Nothing here hard-codes a
// result: every number on screen comes out of runDuel / runRoundRobin /
// compareBotVersions on the seed shown.
import {
  runDuel, runRoundRobin, compareBotVersions,
  exportDuelLogJson, importDuelLogJson,
  ORDERS_PER_DUEL, START_CAPACITY, COST_PER_UNIT,
} from './duel-engine.js';
import { REFERENCE_BOTS, botById, botLabel } from './reference-bots.js';

const params = new URLSearchParams(location.search);
const state = {
  tab: params.get('shot') || 'arena',
  botA: params.get('a') || 'taktik-v2',
  botB: params.get('b') || 'taktik-v1',
  seed: params.get('seed') || 'arena-42',
  step: Number(params.get('step') || 17), // flat step 0..59 across both playings
  playing: false,
  timer: null,
  leagueSeed: params.get('league') || 'league-7',
  versionX: params.get('vx') || 'taktik-v1',
  versionY: params.get('vy') || 'taktik-v2',
  compareSeed: params.get('cmp') || 'cmp-9',
  importMessage: '',
};
if (!['arena', 'replay', 'leaderboard', 'compare', 'developer'].includes(state.tab)) state.tab = 'arena';

const app = document.getElementById('app');
const tabsEl = document.getElementById('tabs');
const TABS = [
  ['arena', 'Arena · live duel'],
  ['replay', 'Replay'],
  ['leaderboard', 'Leaderboard'],
  ['compare', 'Version comparison'],
  ['developer', 'Developer'],
];

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function botOptions(selected) {
  return REFERENCE_BOTS.map((b) =>
    `<option value="${b.id}"${b.id === selected ? ' selected' : ''}>${esc(botLabel(b))}</option>`).join('');
}

function seedHashBanner(log) {
  return `<div class="seedhash">
    <div><div class="k">Seed</div><div class="v">${esc(log.seed)}</div></div>
    <div><div class="k">Duel-log hash</div><div class="v hash">${esc(log.hash)}</div></div>
    <div class="small grow">Same seed + same two bots ⇒ exactly this log, every time.<br>
    Seat priority on equal bids: <b>seat A</b> (fixed).</div>
  </div>`;
}

function rulesStrip() {
  return `<div class="panel rules"><b>Rules:</b> 30 delivery orders · size 1–5 units · ceiling 8–28 pts ·
  each bot starts each playing with <b>24 capacity</b> · cost <b>3 pts/unit</b> ·
  a hidden integer bid is valid only if <b>cost &lt; bid ≤ ceiling</b> with capacity to spare ·
  <b>lowest valid bid wins</b> and earns bid − cost · equal bids → <b>seat A</b> ·
  no valid bid → nobody · same sequence played <b>twice, seats swapped</b> · higher total wins, equal totals draw.</div>`;
}

// Flat step 0..59 -> (playing, round) plus the running totals at that point.
function positionAt(log, step) {
  const clamped = Math.max(0, Math.min(2 * ORDERS_PER_DUEL - 1, step));
  const playing = clamped < ORDERS_PER_DUEL ? 0 : 1;
  const round = log.playings[playing].rounds[clamped % ORDERS_PER_DUEL];
  const seatBot = { A: log.playings[playing].seatA, B: log.playings[playing].seatB };
  const totals = { [log.bots[0]]: 0, [log.bots[1]]: 0 };
  for (let p = 0; p <= playing; p++) {
    const rounds = log.playings[p].rounds;
    const upto = p === playing ? clamped % ORDERS_PER_DUEL : ORDERS_PER_DUEL - 1;
    for (let r = 0; r <= upto; r++) {
      if (rounds[r].winnerBotId) totals[rounds[r].winnerBotId] += rounds[r].profit;
    }
  }
  return { step: clamped, playing, round, seatBot, totals };
}

function trackHtml(log, currentStep) {
  return log.playings.map((p, pi) => `
    <div class="tracklabel">Playing ${pi + 1} — seat A: ${esc(botLabel(botById(p.seatA)))} · seat B: ${esc(botLabel(botById(p.seatB)))} · score A ${p.finalScore.A} : B ${p.finalScore.B}</div>
    <div class="track">${p.rounds.map((r) => {
      const cls = r.winnerSeat === 'A' ? 'wa' : r.winnerSeat === 'B' ? 'wb' : 'none';
      const now = pi * ORDERS_PER_DUEL + r.index === currentStep ? ' now' : '';
      const mark = r.winnerSeat || '·';
      return `<span class="${cls}${now}" title="order ${r.index + 1}: ${r.size}u, ceiling ${r.ceiling}">${mark}</span>`;
    }).join('')}</div>`).join('');
}

function botCardHtml(log, pos, seat) {
  const bot = botById(pos.seatBot[seat]);
  const bid = pos.round.bids[seat === 'A' ? 0 : 1];
  const won = pos.round.winnerSeat === seat;
  const capacity = pos.round.capacityAfter[seat];
  const score = pos.round.scoreAfter[seat];
  return `<div class="botcard ${seat.toLowerCase()}">
    <div class="seat">SEAT ${seat}${seat === 'A' ? ' · WINS TIES' : ''}</div>
    <div class="name">${esc(botLabel(bot))}</div>
    <div class="blurb">${esc(bot.blurb)}</div>
    <div class="bigscore">${score}<span class="small"> pts this playing · ${pos.totals[bot.id]} duel total</span></div>
    <div class="bidline">sealed bid <b>${bid.bid === null ? 'PASS' : bid.bid}</b>
      <span class="small">(${esc(bid.reason)})</span>${won ? `<span class="winbadge">WINS +${pos.round.profit}</span>` : ''}</div>
    <div class="bar"><i style="width:${(capacity / START_CAPACITY) * 100}%"></i></div>
    <div class="capline">capacity left <b>${capacity} / ${START_CAPACITY}</b> units</div>
  </div>`;
}

function duelStageHtml(log, pos) {
  const r = pos.round;
  return `<div class="versus">
    ${botCardHtml(log, pos, 'A')}
    <div class="ordercard">
      <div class="ono">PLAYING ${pos.playing + 1} OF 2 · ORDER ${r.index + 1} OF 30</div>
      <div class="osize">${r.size} units</div>
      <div class="ometa">ceiling <b>${r.ceiling} pts</b> · cost <b>${r.cost} pts</b> (${COST_PER_UNIT}/unit)</div>
      <div class="why">${esc(r.why)}${r.winnerBotId ? ' — ' + esc(botLabel(botById(r.winnerBotId))) + ' +' + r.profit : ''}</div>
    </div>
    ${botCardHtml(log, pos, 'B')}
  </div>`;
}

function recentRoundsHtml(log, pos) {
  const rows = [];
  for (let s = Math.max(0, pos.step - 4); s <= pos.step; s++) {
    const p = positionAt(log, s);
    const r = p.round;
    rows.push(`<tr${s === pos.step ? ' class="now"' : ''}>
      <td>P${p.playing + 1} · #${r.index + 1}</td><td>${r.size}u</td><td>${r.ceiling}</td><td>${r.cost}</td>
      <td>${r.bids[0].bid ?? 'pass'}</td><td>${r.bids[1].bid ?? 'pass'}</td>
      <td>${r.winnerBotId ? esc(botLabel(botById(r.winnerBotId))) + ' +' + r.profit : 'nobody'}</td>
      <td>${esc(r.why)}</td></tr>`);
  }
  return `<table><tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Cost</th>
    <th>Bid A</th><th>Bid B</th><th>Winner</th><th>Why</th></tr>${rows.join('')}</table>`;
}

function renderArena() {
  const log = runDuel(state.seed, botById(state.botA), botById(state.botB));
  const pos = positionAt(log, state.step);
  const finished = state.step >= 2 * ORDERS_PER_DUEL - 1;
  app.innerHTML = `
  <div class="panel">
    <div class="row">
      <div><label>Bot A (seat A first)</label><br><select id="botA">${botOptions(state.botA)}</select></div>
      <div><label>Bot B</label><br><select id="botB">${botOptions(state.botB)}</select></div>
      <div><label>Seed</label><br><input type="text" id="seed" value="${esc(state.seed)}" size="14"></div>
      <div><label>&nbsp;</label><br>
        <button class="act" id="play">${state.playing ? 'Pause' : '▶ Play duel'}</button>
        <button class="ghost" id="back">◀ Step</button>
        <button class="ghost" id="fwd">Step ▶</button>
        <button class="ghost" id="restart">Restart</button>
      </div>
      <div class="grow" style="text-align:right">
        <div class="small">duel total so far</div>
        <div style="font-size:26px;font-weight:800">${esc(botLabel(botById(log.bots[0])))} ${pos.totals[log.bots[0]]}
          : ${pos.totals[log.bots[1]]} ${esc(botLabel(botById(log.bots[1])))}</div>
        ${finished ? `<div class="pos">${log.winnerBotId ? esc(botLabel(botById(log.winnerBotId))) + ' wins the duel' : 'Draw'} · final ${log.totals[log.bots[0]]} : ${log.totals[log.bots[1]]}</div>` : ''}
      </div>
    </div>
    <div style="margin-top:14px">${seedHashBanner(log)}</div>
    ${duelStageHtml(log, pos)}
    ${trackHtml(log, pos.step)}
  </div>
  <div class="panel"><h2>Order by order</h2>${recentRoundsHtml(log, pos)}</div>
  ${rulesStrip()}`;
  wireDuelControls();
}

function renderReplay() {
  const log = runDuel(state.seed, botById(state.botA), botById(state.botB));
  const pos = positionAt(log, state.step);
  const r = pos.round;
  const explain = r.winnerBotId
    ? `${botLabel(botById(r.winnerBotId))} took order ${r.index + 1}: ${r.why}. ` +
      `Bid ${r.bids[r.winnerSeat === 'A' ? 0 : 1].bid} − cost ${r.cost} = +${r.profit} pts, ` +
      `${r.size} capacity spent.`
    : `Order ${r.index + 1} went to nobody — neither sealed bid was valid ` +
      `(A: ${r.bids[0].reason}; B: ${r.bids[1].reason}). ` +
      `A winning bid had to beat cost ${r.cost} without passing ceiling ${r.ceiling}.`;
  app.innerHTML = `
  <div class="panel">
    <div class="row">
      <div><label>Replay seed</label><br><input type="text" id="seed" value="${esc(state.seed)}" size="14"></div>
      <div><label>Bot A</label><br><select id="botA">${botOptions(state.botA)}</select></div>
      <div><label>Bot B</label><br><select id="botB">${botOptions(state.botB)}</select></div>
      <div><label>Step through</label><br>
        <button class="ghost" id="back">◀ Prev order</button>
        <button class="act" id="fwd">Next order ▶</button>
        <button class="ghost" id="restart">From start</button>
      </div>
      <div class="grow small">Opening a finished duel from its seed rebuilds the identical log —
        verify it against the hash below, then step every order.</div>
    </div>
    <div style="margin-top:14px">${seedHashBanner(log)}</div>
    ${duelStageHtml(log, pos)}
    <p style="font-size:18px"><b>Why:</b> ${esc(explain)}</p>
    ${trackHtml(log, pos.step)}
  </div>
  <div class="panel"><h2>Full log — playing ${pos.playing + 1}</h2>
    <table><tr><th>#</th><th>Size</th><th>Ceiling</th><th>Cost</th><th>Bid A</th><th>Bid B</th><th>Winner</th><th>Score A:B</th><th>Cap A:B</th></tr>
    ${log.playings[pos.playing].rounds.map((x) => `<tr${x.index === r.index ? ' class="now"' : ''}>
      <td>${x.index + 1}</td><td>${x.size}u</td><td>${x.ceiling}</td><td>${x.cost}</td>
      <td>${x.bids[0].bid ?? 'pass'}</td><td>${x.bids[1].bid ?? 'pass'}</td>
      <td>${x.winnerBotId ? esc(botLabel(botById(x.winnerBotId))) + ' +' + x.profit : 'nobody'}</td>
      <td>${x.scoreAfter.A}:${x.scoreAfter.B}</td><td>${x.capacityAfter.A}:${x.capacityAfter.B}</td></tr>`).join('')}
    </table>
    <p class="small">Final totals — ${esc(botLabel(botById(log.bots[0])))} ${log.totals[log.bots[0]]} :
      ${log.totals[log.bots[1]]} ${esc(botLabel(botById(log.bots[1])))} ·
      ${log.winnerBotId ? esc(botLabel(botById(log.winnerBotId))) + ' wins' : 'draw'}.</p>
  </div>
  ${rulesStrip()}`;
  wireDuelControls();
}

function wireDuelControls() {
  const rerun = () => { stopPlaying(); render(); };
  document.getElementById('botA').onchange = (e) => { state.botA = e.target.value; state.step = 0; rerun(); };
  document.getElementById('botB').onchange = (e) => { state.botB = e.target.value; state.step = 0; rerun(); };
  document.getElementById('seed').onchange = (e) => { state.seed = e.target.value.trim() || 'arena-42'; state.step = 0; rerun(); };
  document.getElementById('back').onclick = () => { stopPlaying(); state.step = Math.max(0, state.step - 1); render(); };
  document.getElementById('fwd').onclick = () => { stopPlaying(); state.step = Math.min(59, state.step + 1); render(); };
  document.getElementById('restart').onclick = () => { stopPlaying(); state.step = 0; render(); };
  const play = document.getElementById('play');
  if (play) play.onclick = () => {
    if (state.playing) { stopPlaying(); render(); return; }
    if (state.step >= 59) state.step = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      state.step += 1;
      if (state.step >= 59) { state.step = 59; stopPlaying(); }
      render();
    }, 650);
    render();
  };
}

function stopPlaying() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

function renderLeaderboard() {
  const league = runRoundRobin(REFERENCE_BOTS, state.leagueSeed);
  app.innerHTML = `
  <div class="panel">
    <div class="row">
      <div><h2 style="margin:0">Round-robin leaderboard</h2>
      <div class="small">Every pair meets in both seat orders (${league.fixtures.length} duels) ·
        league points 3 per win, 1 per draw · average score per duel.</div></div>
      <div class="grow"></div>
      <div><label>League seed</label><br><input type="text" id="leagueSeed" value="${esc(state.leagueSeed)}" size="12"></div>
    </div>
    <table style="font-size:18px;margin-top:12px">
      <tr><th>#</th><th style="text-align:left">Bot</th><th>P</th><th>W</th><th>D</th><th>L</th>
      <th>League pts</th><th>Avg score</th><th>Score diff</th></tr>
      ${league.rows.map((r, i) => `<tr${i === 0 ? ' class="now"' : ''}>
        <td>${i + 1}</td><td style="text-align:left"><b>${esc(botLabel(botById(r.botId)))}</b>
        <span class="small">${esc(botById(r.botId).blurb)}</span></td>
        <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
        <td><b>${r.points}</b></td><td>${r.averageScore.toFixed(1)}</td>
        <td>${r.scoreDiff >= 0 ? '+' : ''}${r.scoreDiff}</td></tr>`).join('')}
    </table>
    <p class="small">Deterministic: league seed <span class="mono">${esc(league.leagueSeed)}</span> always
      produces this table. Fixture hashes: ${league.fixtures.slice(0, 3).map((f) => `<span class="mono">${esc(f.hash)}</span>`).join(' · ')} …</p>
  </div>
  ${rulesStrip()}`;
  document.getElementById('leagueSeed').onchange = (e) => {
    state.leagueSeed = e.target.value.trim() || 'league-7'; render();
  };
}

function renderCompare() {
  const opponents = REFERENCE_BOTS.filter((b) => b.id !== state.versionX && b.id !== state.versionY).slice(0, 3);
  const cmp = compareBotVersions(botById(state.versionX), botById(state.versionY), opponents, state.compareSeed);
  const totalDiff = cmp.totalY - cmp.totalX;
  const maxScore = Math.max(...cmp.perOpponent.flatMap((o) => [o.scoreX, o.scoreY]), 1);
  app.innerHTML = `
  <div class="panel">
    <div class="row">
      <div><label>Version X</label><br><select id="vx">${botOptions(state.versionX)}</select></div>
      <div><label>Version Y</label><br><select id="vy">${botOptions(state.versionY)}</select></div>
      <div><label>Base seed</label><br><input type="text" id="cmpSeed" value="${esc(state.compareSeed)}" size="12"></div>
      <div class="grow small">Both versions face the same three opponents
        (${opponents.map((o) => esc(botLabel(o))).join(', ')}) on identical seeds —
        only the bot version changes.</div>
    </div>
    <div class="row" style="margin-top:16px;align-items:baseline">
      <div style="font-size:30px;font-weight:800">${esc(botLabel(botById(cmp.versionX)))} ${cmp.totalX}
        → ${esc(botLabel(botById(cmp.versionY)))} ${cmp.totalY}</div>
      <div class="${totalDiff >= 0 ? 'pos' : 'neg'}" style="font-size:26px">
        ${totalDiff >= 0 ? '+' : ''}${totalDiff} pts ${totalDiff >= 0 ? 'improvement' : 'regression'}</div>
    </div>
    <table style="font-size:17px;margin-top:10px">
      <tr><th style="text-align:left">Opponent (same seed)</th><th>X score</th><th>Y score</th><th>Difference</th><th style="text-align:left">Y vs X</th></tr>
      ${cmp.perOpponent.map((o) => `<tr>
        <td style="text-align:left"><b>${esc(o.opponentName)}</b> <span class="small mono">${esc(o.seed)}</span></td>
        <td>${o.scoreX} <span class="small">(opp ${o.opponentScoreX})</span></td>
        <td>${o.scoreY} <span class="small">(opp ${o.opponentScoreY})</span></td>
        <td class="${o.diff >= 0 ? 'pos' : 'neg'}">${o.diff >= 0 ? '+' : ''}${o.diff}</td>
        <td style="text-align:left"><div class="diffbar" style="width:${Math.max(4, (o.scoreY / maxScore) * 100)}%"></div></td></tr>`).join('')}
    </table>
  </div>
  <div class="panel"><h2>Orders where the result changed</h2>
    <div class="changed"><table>
      <tr><th style="text-align:left">Opponent</th><th>Playing</th><th>Order</th><th>Size</th><th>Ceiling</th>
      <th style="text-align:left">Version X</th><th style="text-align:left">Version Y</th></tr>
      ${cmp.perOpponent.flatMap((o) => o.changedOrders.slice(0, 9).map((c) => `<tr>
        <td style="text-align:left">${esc(o.opponentName)}</td><td>${c.playing}</td><td>#${c.order}</td>
        <td>${c.size}u</td><td>${c.ceiling}</td>
        <td style="text-align:left">${esc(c.versionX)}</td><td style="text-align:left">${esc(c.versionY)}</td></tr>`)).join('')}
    </table></div>
    <p class="small">${cmp.perOpponent.reduce((s, o) => s + o.changedOrders.length, 0)} changed orders in total
      across the three fixtures (first 9 per opponent shown).</p>
  </div>
  ${rulesStrip()}`;
  document.getElementById('vx').onchange = (e) => { state.versionX = e.target.value; render(); };
  document.getElementById('vy').onchange = (e) => { state.versionY = e.target.value; render(); };
  document.getElementById('cmpSeed').onchange = (e) => { state.compareSeed = e.target.value.trim() || 'cmp-9'; render(); };
}

function renderDeveloper() {
  const log = runDuel(state.seed, botById(state.botA), botById(state.botB));
  app.innerHTML = `
  <div class="panel">
    <h2>Developer — the bot interface</h2>
    <p>A bot is a JavaScript object whose <span class="mono">bid(visibleState)</span> returns one hidden
      integer bid, or <span class="mono">null</span> to pass. It sees the order and its own state only —
      never the rival's bid, capacity or score. Add a bot in
      <span class="mono">src/reference-bots.js</span> and list it in <span class="mono">REFERENCE_BOTS</span>.</p>
    <pre>export const myBot = {
  id: 'my-bot', name: 'MyBot', version: '1.0',
  blurb: 'What this strategy does, in one line.',
  bid(state) {
    // state: { seed, playing, seat, orderIndex, ordersLeft,
    //          order: { size, ceiling, cost },
    //          ownCapacity, ownScore, startCapacity: 24,
    //          costPerUnit: 3, random() }
    const { ceiling, cost } = state.order;
    if (ceiling &lt;= cost) return null;          // no valid bid exists
    return cost + 1;                            // cheapest valid bid
    // valid only if cost &lt; bid &lt;= ceiling and capacity suffices;
    // use state.random() (seeded) — never Math.random() — to replay.
  },
};</pre>
  </div>
  <div class="panel">
    <h2>Duel-log JSON export / import</h2>
    <p class="small">Export the current duel (${esc(botLabel(botById(log.bots[0])))} vs
      ${esc(botLabel(botById(log.bots[1])))}, seed <span class="mono">${esc(log.seed)}</span>,
      hash <span class="mono">${esc(log.hash)}</span>) as
      <span class="mono">botarena-duel-log/v1</span> JSON, or paste a log to import and verify:
      the hash is recomputed and both 30-round playings are re-checked.</p>
    <textarea id="logText">${esc(exportDuelLogJson(log))}</textarea>
    <div class="row" style="margin-top:10px">
      <button class="act" id="downloadLog">Download duel log JSON</button>
      <button class="ghost" id="verifyLog">Import &amp; verify pasted log</button>
      <span id="importMsg" class="small">${esc(state.importMessage)}</span>
    </div>
  </div>
  ${rulesStrip()}`;
  document.getElementById('downloadLog').onclick = () => {
    const blob = new Blob([document.getElementById('logText').value], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'botarena-' + log.seed + '-' + log.hash + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  document.getElementById('verifyLog').onclick = () => {
    try {
      const imported = importDuelLogJson(document.getElementById('logText').value);
      state.importMessage = 'Verified: seed ' + imported.seed + ', hash ' + imported.hash +
        ', totals ' + Object.values(imported.totals).join(' : ') + '.';
    } catch (err) {
      state.importMessage = 'Import rejected: ' + err.message;
    }
    render();
  };
}

function render() {
  tabsEl.innerHTML = TABS.map(([id, label]) =>
    `<button data-tab="${id}" class="${state.tab === id ? 'on' : ''}">${label}</button>`).join('');
  tabsEl.querySelectorAll('button').forEach((b) => {
    b.onclick = () => { stopPlaying(); state.tab = b.dataset.tab; render(); };
  });
  ({ arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard,
     compare: renderCompare, developer: renderDeveloper })[state.tab]();
}

render();
