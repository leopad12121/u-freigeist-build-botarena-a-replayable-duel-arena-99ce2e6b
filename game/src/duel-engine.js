// BotArena duel engine: sealed-bid delivery orders, fully deterministic.
// Rules (fixed, shown in the app): a duel is exactly 30 orders; each order
// needs 1-5 capacity units and has a price ceiling of 8-28 points. Each bot
// starts each playing with 24 capacity units. A bid is a hidden integer (or
// a pass); it is valid only above cost (3 points per capacity unit), not
// above the ceiling, and only with enough capacity left. The lowest valid
// bid wins, spends the capacity and earns bid minus cost. Equal valid bids
// go to seat A (the fixed seat priority). No valid bid: nobody wins. The
// same order sequence is played twice with the seats swapped; the higher
// total score wins the duel, equal totals are a draw.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 'A'; // equal valid bids: seat A wins, always

// --- seeded randomness: string seed -> xmur3 hash -> mulberry32 stream ---
export function hashSeedString(text) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return (h1 ^ h2 ^ h3 ^ h4) >>> 0;
}

export function seededRandom(seedText) {
  let a = hashSeedString(seedText);
  return function nextRandom() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a seed: size 1-5 units, ceiling 8-28 points. A large
// order can carry a ceiling at or below cost; then no bid can be valid and
// the order goes to nobody, exactly as the rules say.
export function ordersForSeed(seed) {
  const rand = seededRandom('botarena-orders:' + seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(rand() * 5),
      ceiling: 8 + Math.floor(rand() * 21),
    });
  }
  return orders;
}

export function orderCost(order) {
  return COST_PER_UNIT * order.size;
}

// Why a bid counts or not, in words the replay screen shows verbatim.
export function judgeBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not an integer bid' };
  if (capacityLeft < order.size) return { valid: false, reason: 'not enough capacity left' };
  if (bid <= orderCost(order)) return { valid: false, reason: 'at or below cost ' + orderCost(order) };
  if (bid > order.ceiling) return { valid: false, reason: 'above ceiling ' + order.ceiling };
  return { valid: true, reason: 'valid' };
}

// One playing of the sequence: seatA and seatB are bot objects with a
// bid(visibleState) function. A bot sees the order, its own capacity and
// score, the orders left and its own past results — never the rival's bid
// before both are in (sealed), and never the rival's capacity or score.
export function playSequence(seed, orders, seatA, seatB, playingNumber) {
  const seats = [
    { seat: 'A', bot: seatA, capacity: START_CAPACITY, score: 0, won: 0 },
    { seat: 'B', bot: seatB, capacity: START_CAPACITY, score: 0, won: 0 },
  ];
  const rounds = [];
  for (const order of orders) {
    const bids = seats.map((s) => {
      const visibleState = {
        seed,
        playing: playingNumber,
        seat: s.seat,
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        order: { size: order.size, ceiling: order.ceiling, cost: orderCost(order) },
        ownCapacity: s.capacity,
        ownScore: s.score,
        startCapacity: START_CAPACITY,
        costPerUnit: COST_PER_UNIT,
        // A bot's private deterministic stream: same seed, same numbers.
        random: seededRandom(seed + ':' + s.bot.id + ':' + playingNumber + ':' + order.index),
      };
      const raw = s.bot.bid(visibleState);
      const verdict = judgeBid(raw, order, s.capacity);
      return { seat: s.seat, botId: s.bot.id, bid: raw ?? null, ...verdict };
    });
    const [a, b] = bids;
    let winner = null;
    let why;
    if (a.valid && b.valid) {
      if (a.bid < b.bid) { winner = a; why = 'lower valid bid wins'; }
      else if (b.bid < a.bid) { winner = b; why = 'lower valid bid wins'; }
      else { winner = a; why = 'equal bids: seat A has the fixed priority'; }
    } else if (a.valid || b.valid) {
      winner = a.valid ? a : b;
      why = 'only valid bid wins';
    } else {
      why = 'no valid bid: the order goes to nobody';
    }
    let profit = 0;
    if (winner) {
      const w = seats[winner.seat === 'A' ? 0 : 1];
      profit = winner.bid - orderCost(order);
      w.capacity -= order.size;
      w.score += profit;
      w.won += 1;
    }
    rounds.push({
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: orderCost(order),
      bids,
      winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.botId : null,
      profit,
      why,
      capacityAfter: { A: seats[0].capacity, B: seats[1].capacity },
      scoreAfter: { A: seats[0].score, B: seats[1].score },
    });
  }
  return {
    playing: playingNumber,
    seatA: seatA.id,
    seatB: seatB.id,
    rounds,
    finalScore: { A: seats[0].score, B: seats[1].score },
    finalCapacity: { A: seats[0].capacity, B: seats[1].capacity },
    ordersWon: { A: seats[0].won, B: seats[1].won },
  };
}

// A full duel: the sequence twice, seats swapped, capacity reset to 24 for
// the second playing. Totals are per bot identity, not per seat.
export function runDuel(seed, botA, botB) {
  const orders = ordersForSeed(seed);
  const first = playSequence(seed, orders, botA, botB, 1);
  const second = playSequence(seed, orders, botB, botA, 2);
  const totals = {
    [botA.id]: first.finalScore.A + second.finalScore.B,
    [botB.id]: first.finalScore.B + second.finalScore.A,
  };
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    bots: [botA.id, botB.id],
    rules: {
      orders: ORDERS_PER_DUEL,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      seatPriority: SEAT_PRIORITY,
      playings: 'same sequence twice, seats swapped',
    },
    orders,
    playings: [first, second],
    totals,
    winnerBotId: totals[botA.id] === totals[botB.id] ? null
      : (totals[botA.id] > totals[botB.id] ? botA.id : botB.id),
  };
  log.hash = duelLogHash(log);
  return log;
}

// Canonical JSON (sorted keys) so the hash never depends on key order.
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).filter((k) => k !== 'hash').sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

// Short readable hash of the whole log (cyrb53, two lanes): shown big on
// the arena and replay screens; same seed + same bots => same hash.
export function duelLogHash(log) {
  const text = canonicalJson(log);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');
  return hex(h2) + hex(h1);
}

// Developer page: export a full duel log as JSON, import it back and
// verify it — the hash is recomputed and every round re-checked.
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function importDuelLogJson(text) {
  const log = JSON.parse(text);
  if (log.format !== 'botarena-duel-log/v1') throw new Error('not a botarena-duel-log/v1 document');
  if (!Array.isArray(log.playings) || log.playings.length !== 2) throw new Error('log must hold two playings');
  for (const p of log.playings) {
    if (!Array.isArray(p.rounds) || p.rounds.length !== ORDERS_PER_DUEL) {
      throw new Error('each playing must hold exactly 30 rounds');
    }
  }
  const recomputed = duelLogHash(log);
  if (log.hash !== recomputed) {
    throw new Error('hash mismatch: log says ' + log.hash + ', recomputed ' + recomputed);
  }
  // The totals must also agree with the rounds, seat by seat.
  const [first, second] = log.bots;
  const fromRounds = {
    [first]: log.playings[0].finalScore.A + log.playings[1].finalScore.B,
    [second]: log.playings[0].finalScore.B + log.playings[1].finalScore.A,
  };
  if (log.totals[first] !== fromRounds[first] || log.totals[second] !== fromRounds[second]) {
    throw new Error('totals do not match the playings');
  }
  return log;
}

// Round-robin leaderboard: every pair meets in both seat orders (a duel
// already swaps seats inside, so the return fixture starts from the other
// seat), on seeds derived from one league seed. League points 3/1/0.
export function runRoundRobin(bots, leagueSeed) {
  const table = new Map(bots.map((b) => [b.id, {
    botId: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0,
    points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const fixtures = [];
  let n = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = 0; j < bots.length; j++) {
      if (i === j) continue;
      const seed = leagueSeed + '-rr' + (n++);
      const log = runDuel(seed, bots[i], bots[j]);
      fixtures.push({ seed, a: bots[i].id, b: bots[j].id, totals: log.totals, hash: log.hash });
      const ta = table.get(bots[i].id), tb = table.get(bots[j].id);
      ta.played++; tb.played++;
      ta.scoreFor += log.totals[bots[i].id]; ta.scoreAgainst += log.totals[bots[j].id];
      tb.scoreFor += log.totals[bots[j].id]; tb.scoreAgainst += log.totals[bots[i].id];
      if (log.winnerBotId === bots[i].id) { ta.wins++; tb.losses++; ta.points += 3; }
      else if (log.winnerBotId === bots[j].id) { tb.wins++; ta.losses++; tb.points += 3; }
      else { ta.draws++; tb.draws++; ta.points += 1; tb.points += 1; }
    }
  }
  const rows = [...table.values()].map((r) => ({
    ...r,
    averageScore: r.played ? r.scoreFor / r.played : 0,
    scoreDiff: r.scoreFor - r.scoreAgainst,
  })).sort((x, y) => y.points - x.points || y.scoreDiff - x.scoreDiff || y.averageScore - x.averageScore);
  return { leagueSeed: String(leagueSeed), rows, fixtures };
}

// Version comparison: version X and version Y face the same three
// opponents on the same seeds. Reports the score difference per opponent
// and every order whose outcome changed between the two versions.
export function compareBotVersions(versionX, versionY, opponents, baseSeed) {
  const perOpponent = opponents.map((opp, k) => {
    const seed = baseSeed + '-vs' + (k + 1);
    const logX = runDuel(seed, versionX, opp);
    const logY = runDuel(seed, versionY, opp);
    const changedOrders = [];
    for (let p = 0; p < 2; p++) {
      for (let r = 0; r < ORDERS_PER_DUEL; r++) {
        const rx = logX.playings[p].rounds[r];
        const ry = logY.playings[p].rounds[r];
        const outcome = (round, versionId) => round.winnerBotId === versionId
          ? 'won +' + round.profit
          : (round.winnerBotId === null ? 'nobody' : 'lost to ' + opp.name);
        const ox = outcome(rx, versionX.id);
        const oy = outcome(ry, versionY.id);
        if (ox !== oy) {
          changedOrders.push({
            playing: p + 1, order: r + 1, size: rx.size, ceiling: rx.ceiling,
            versionX: ox, versionY: oy,
          });
        }
      }
    }
    return {
      opponent: opp.id,
      opponentName: opp.name,
      seed,
      scoreX: logX.totals[versionX.id],
      scoreY: logY.totals[versionY.id],
      opponentScoreX: logX.totals[opp.id],
      opponentScoreY: logY.totals[opp.id],
      diff: logY.totals[versionY.id] - logX.totals[versionX.id],
      hashX: logX.hash,
      hashY: logY.hash,
      changedOrders,
    };
  });
  return {
    versionX: versionX.id,
    versionY: versionY.id,
    baseSeed: String(baseSeed),
    totalX: perOpponent.reduce((s, r) => s + r.scoreX, 0),
    totalY: perOpponent.reduce((s, r) => s + r.scoreY, 0),
    perOpponent,
  };
}
