// The bot interface and the built-in reference bots.
//
// A bot is a plain object { id, name, version, blurb, bid } where
// bid(visibleState) returns one hidden integer bid, or null to pass.
// visibleState = {
//   seed, playing (1|2), seat ('A'|'B'), orderIndex (0..29),
//   ordersLeft (30..1), order: { size, ceiling, cost },
//   ownCapacity, ownScore, startCapacity (24), costPerUnit (3),
//   random()  // private deterministic stream for this seed/bot/order
// }
// A bid is valid only if cost < bid <= ceiling and ownCapacity >= size;
// anything else (including a pass) simply cannot win the order. To add a
// bot: write one object like the ones below and add it to REFERENCE_BOTS.
// Behaviour must be deterministic: use visibleState.random(), never
// Math.random(), so the same seed always replays the same duel.

function clampBid(wanted, state) {
  const { size, ceiling, cost } = state.order;
  if (state.ownCapacity < size) return null;
  if (ceiling <= cost) return null; // no valid bid exists on this order
  return Math.max(cost + 1, Math.min(ceiling, Math.round(wanted)));
}

// Sprint: bids barely above cost to win volume early, while capacity lasts.
export const sprintBot = {
  id: 'sprint', name: 'Sprint', version: '1.0',
  blurb: 'Bids cost+1 or cost+2 to win volume before capacity runs out.',
  bid(state) {
    const margin = state.order.size >= 4 ? 2 : 1;
    return clampBid(state.order.cost + margin, state);
  },
};

// Marge: bids for margin — a fat slice of the ceiling or not at all.
export const margeBot = {
  id: 'marge', name: 'Marge', version: '1.0',
  blurb: 'Bids near the ceiling; passes when the margin is thin.',
  bid(state) {
    const { ceiling, cost } = state.order;
    if (ceiling - cost < 6) return null;
    return clampBid(cost + Math.ceil((ceiling - cost) * 0.72), state);
  },
};

// Taktik v1: adapts to remaining capacity and orders left — cheap when
// capacity is plentiful, picky when it must stretch to the end.
export const taktikV1Bot = {
  id: 'taktik-v1', name: 'Taktik', version: '1.0',
  blurb: 'Capacity-aware: margin grows as capacity per remaining order shrinks.',
  bid(state) {
    const perOrder = state.ownCapacity / Math.max(1, state.ordersLeft);
    const { ceiling, cost, size } = state.order;
    if (perOrder < 0.55 && ceiling - cost < 5) return null;
    const share = perOrder > 1.1 ? 0.18 : perOrder > 0.8 ? 0.34 : 0.52;
    return clampBid(cost + Math.max(1, Math.round((ceiling - cost) * share)) + (size >= 5 ? 1 : 0), state);
  },
};

// Taktik v2: the newer version — prices each capacity unit, refuses
// low profit-per-unit orders early, spends freely in the last orders.
export const taktikV2Bot = {
  id: 'taktik-v2', name: 'Taktik', version: '2.0',
  blurb: 'Profit-per-unit pricing; hoards early, spends down late.',
  bid(state) {
    const { ceiling, cost, size } = state.order;
    const headroom = ceiling - cost;
    if (headroom <= 0) return null;
    const late = state.ordersLeft <= 6;
    const scarcity = state.ownCapacity / Math.max(1, state.ordersLeft);
    // Capacity is the scarce resource (24 units against ~90 units of
    // demand), so v2 prices profit per unit: early on it refuses orders
    // whose headroom per unit is thin and lets cheap rivals burn their
    // capacity on +1 wins, then collects the rich orders at a firm
    // share of the headroom. In the endgame unused capacity is worth
    // nothing, so the bar drops and the share halves to win volume.
    if (!late && headroom / size < 2.8) return null;
    const share = late ? 0.28 : 0.55 * (scarcity > 1 ? 0.8 : 1.15);
    return clampBid(cost + 1 + Math.round(headroom * share), state);
  },
};

// Zufall-fix: seeded pseudo-random bids — wild, but the same seed always
// produces the same wildness, so its duels replay exactly.
export const zufallFixBot = {
  id: 'zufall-fix', name: 'Zufall-fix', version: '1.0',
  blurb: 'Seeded pseudo-random margin; deterministic per seed.',
  bid(state) {
    const { ceiling, cost } = state.order;
    if (ceiling <= cost) return null;
    if (state.random() < 0.12) return null;
    return clampBid(cost + 1 + Math.floor(state.random() * (ceiling - cost)), state);
  },
};

// Mauer: a wall early — passes almost everything, then buys the endgame
// with a full 24 capacity while rivals are spent.
export const mauerBot = {
  id: 'mauer', name: 'Mauer', version: '1.0',
  blurb: 'Passes early, spends a full capacity bar on the last orders.',
  bid(state) {
    const { ceiling, cost } = state.order;
    if (state.ordersLeft > 11 && ceiling - cost < 13) return null;
    const share = state.ordersLeft > 11 ? 0.55 : 0.22;
    return clampBid(cost + Math.max(1, Math.round((ceiling - cost) * share)), state);
  },
};

export const REFERENCE_BOTS = [sprintBot, margeBot, taktikV1Bot, taktikV2Bot, zufallFixBot, mauerBot];

export function botById(id) {
  return REFERENCE_BOTS.find((b) => b.id === id) || REFERENCE_BOTS[0];
}

export function botLabel(bot) {
  return bot.name + ' v' + bot.version;
}
