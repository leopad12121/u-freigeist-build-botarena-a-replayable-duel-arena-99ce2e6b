// BotArena engine tests: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ordersForSeed, judgeBid, runDuel, runRoundRobin, compareBotVersions,
  exportDuelLogJson, importDuelLogJson, ORDERS_PER_DUEL, START_CAPACITY,
} from '../game/src/duel-engine.js';
import { REFERENCE_BOTS, botById } from '../game/src/reference-bots.js';

test('orders: exactly 30, size 1-5, ceiling 8-28', () => {
  for (const seed of ['arena-42', 'x', 'league-7-rr0', '']) {
    const orders = ordersForSeed(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
    }
  }
});

test('bid validity: above cost, not above ceiling, capacity, integer, pass', () => {
  const order = { size: 2, ceiling: 20 }; // cost 6
  assert.equal(judgeBid(7, order, 24).valid, true);
  assert.equal(judgeBid(20, order, 24).valid, true);
  assert.equal(judgeBid(6, order, 24).valid, false); // at cost
  assert.equal(judgeBid(21, order, 24).valid, false); // above ceiling
  assert.equal(judgeBid(10, order, 1).valid, false); // capacity
  assert.equal(judgeBid(10.5, order, 24).valid, false);
  assert.equal(judgeBid(null, order, 24).reason, 'pass');
});

test('determinism: same seed and bots give identical log and hash', () => {
  const a = runDuel('arena-42', botById('taktik-v2'), botById('zufall-fix'));
  const b = runDuel('arena-42', botById('taktik-v2'), botById('zufall-fix'));
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a, b);
  const c = runDuel('arena-43', botById('taktik-v2'), botById('zufall-fix'));
  assert.notEqual(a.hash, c.hash);
});

test('duel shape: two swapped playings, capacity reset, totals add up', () => {
  const log = runDuel('arena-42', botById('taktik-v2'), botById('sprint'));
  assert.equal(log.playings.length, 2);
  assert.equal(log.playings[0].seatA, 'taktik-v2');
  assert.equal(log.playings[1].seatA, 'sprint'); // seats swapped
  for (const p of log.playings) {
    assert.equal(p.rounds.length, ORDERS_PER_DUEL);
    for (const r of p.rounds) {
      assert.ok(r.capacityAfter.A >= 0 && r.capacityAfter.A <= START_CAPACITY);
      assert.ok(r.capacityAfter.B >= 0 && r.capacityAfter.B <= START_CAPACITY);
      if (r.winnerBotId) assert.equal(r.profit, r.bids[r.winnerSeat === 'A' ? 0 : 1].bid - r.cost);
    }
  }
  assert.equal(log.totals['taktik-v2'], log.playings[0].finalScore.A + log.playings[1].finalScore.B);
  assert.equal(log.totals.sprint, log.playings[0].finalScore.B + log.playings[1].finalScore.A);
});

test('equal valid bids go to seat A; no valid bid goes to nobody', () => {
  const flat = (id) => ({ id, name: id, version: '1', blurb: '', bid: (s) => s.order.cost + 1 });
  const log = runDuel('tie-seed', flat('flat-a'), flat('flat-b'));
  for (const p of log.playings) {
    for (const r of p.rounds) {
      if (r.bids[0].valid && r.bids[1].valid) {
        assert.equal(r.winnerSeat, 'A');
        assert.match(r.why, /seat A/);
      }
      if (!r.bids[0].valid && !r.bids[1].valid) assert.equal(r.winnerBotId, null);
    }
  }
});

test('export/import round-trips and tampering is rejected', () => {
  const log = runDuel('arena-42', botById('marge'), botById('mauer'));
  const back = importDuelLogJson(exportDuelLogJson(log));
  assert.equal(back.hash, log.hash);
  const tampered = exportDuelLogJson(log).replace('"profit": ' + log.playings[0].rounds.find((r) => r.profit > 0).profit, '"profit": 999');
  assert.throws(() => importDuelLogJson(tampered), /hash mismatch/);
  assert.throws(() => importDuelLogJson('{"format":"other"}'), /not a botarena/);
});

test('round-robin: both seat orders, points 3/1/0, sorted table', () => {
  const league = runRoundRobin(REFERENCE_BOTS, 'league-7');
  assert.equal(league.fixtures.length, REFERENCE_BOTS.length * (REFERENCE_BOTS.length - 1));
  for (const row of league.rows) {
    assert.equal(row.played, 2 * (REFERENCE_BOTS.length - 1));
    assert.equal(row.wins + row.draws + row.losses, row.played);
    assert.equal(row.points, row.wins * 3 + row.draws);
    assert.ok(row.averageScore > 0);
  }
  for (let i = 1; i < league.rows.length; i++) {
    assert.ok(league.rows[i - 1].points >= league.rows[i].points);
  }
  assert.deepEqual(runRoundRobin(REFERENCE_BOTS, 'league-7').rows, league.rows);
});

test('version comparison: same opponents and seeds, changed orders listed', () => {
  const cmp = compareBotVersions(botById('taktik-v1'), botById('taktik-v2'),
    [botById('sprint'), botById('marge'), botById('mauer')], 'cmp-9');
  assert.equal(cmp.perOpponent.length, 3);
  for (const o of cmp.perOpponent) {
    assert.equal(o.diff, o.scoreY - o.scoreX);
    assert.ok(Array.isArray(o.changedOrders));
  }
  assert.equal(cmp.totalY - cmp.totalX, cmp.perOpponent.reduce((s, o) => s + o.diff, 0));
});
