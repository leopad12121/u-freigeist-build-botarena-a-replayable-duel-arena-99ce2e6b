# u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leopad12121/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leopad12121/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot
strategies place sealed bids on 30 delivery orders; the same sequence is
played twice with seats swapped; every duel replays exactly from its seed
and carries a short log hash. Screens: live Arena, Replay, round-robin
Leaderboard, bot Version comparison, and a Developer page with the bot
interface plus duel-log JSON export/import.

## Run it

```sh
python3 -m http.server 8080 --directory game
# open http://localhost:8080 in desktop Chrome
```

Static files only, no build step, no network requests. Deep links such as
`?shot=replay&seed=arena-42&a=taktik-v2&b=sprint&step=41` open a screen at
a given state (that is how the screenshots were captured).

## Rules (as implemented)

- Exactly 30 delivery orders; each needs 1–5 capacity units, ceiling 8–28 points.
- Each bot starts each of the two playings with 24 capacity units.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, then submit one hidden integer bid, or pass.
- A bid is valid only above cost (3 points per capacity unit), not above the
  ceiling, and with enough capacity left.
- Lowest valid bid wins; equal bids go to seat A (the fixed seat priority,
  shown in the app); no valid bid means the order goes to nobody.
- The winner spends the capacity and earns its own bid minus its cost.
- The sequence is played twice with seats swapped; higher total wins, equal
  totals are a draw.

Built-in deterministic bots: Sprint (volume), Marge (margin), Taktik v1 and
v2 (capacity-aware; the version-comparison pair), Zufall-fix (seeded
pseudo-random) and Mauer (endgame hoarder).

## Bot interface

A bot is a JavaScript object in `game/src/reference-bots.js`:

```js
export const myBot = {
  id: 'my-bot', name: 'MyBot', version: '1.0',
  blurb: 'What this strategy does, in one line.',
  bid(state) {
    // state: { seed, playing, seat, orderIndex, ordersLeft,
    //          order: { size, ceiling, cost },
    //          ownCapacity, ownScore, startCapacity: 24,
    //          costPerUnit: 3, random() }
    const { ceiling, cost } = state.order;
    if (ceiling <= cost) return null; // pass: no valid bid exists
    return cost + 1;                  // cheapest valid bid
  },
};
```

To add a bot, write one such object and add it to `REFERENCE_BOTS`; it then
appears in every screen, including the round-robin. Use `state.random()`
(a seeded stream) instead of `Math.random()` so duels replay exactly. The
engine lives in `game/src/duel-engine.js` (`runDuel`, `runRoundRobin`,
`compareBotVersions`, `exportDuelLogJson`, `importDuelLogJson`).

## Tests

```sh
node --test tests/engine.test.mjs
```

Covers determinism (same seed ⇒ identical log and hash), the bid-validity
rules, seat-swap totals, log export/import verification, the round-robin
table and version comparison.

## Entry program

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to `/output` and writes `dossier.json` with the vendored
make.fun game library in `vendor/makefun-game.ts` (make.fun's own file,
unchanged). No third-party libraries are used by the app itself.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
