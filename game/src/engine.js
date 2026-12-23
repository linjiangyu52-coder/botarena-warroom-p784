// BotArena engine: sealed-bid delivery-order duels, fully deterministic.
// A bot is a function bid(visibleState) -> integer bid | null (pass).
// visibleState: { orderIndex, ordersLeft, size, ceiling, cost, capacityLeft,
//                 opponentCapacityLeft, score, opponentScore, leg, seat, seed }

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;

export function hashString(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededRandom(seedText) {
  let state = hashString(seedText) || 1;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeOrders(seed) {
  const rand = seededRandom('orders:' + seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    const size = 1 + Math.floor(rand() * 5);
    const cost = COST_PER_UNIT * size;
    const headroom = 2 + Math.floor(rand() * 11);
    const ceiling = Math.max(8, Math.min(28, cost + headroom));
    orders.push({ index: i, size, ceiling, cost });
  }
  return orders;
}

function clampBid(state, bid) {
  if (bid === null || bid === undefined) return null;
  bid = Math.round(bid);
  if (state.size > state.capacityLeft) return null;
  if (bid <= state.cost || bid > state.ceiling) return null;
  return bid;
}

// --- Reference bots -------------------------------------------------------
export const BOTS = [
  {
    id: 'sprint', name: 'Sprint', tag: 'volume', color: '#ffb454',
    blurb: 'Bids cost+1 on everything it can carry. Wins the tape, starves late.',
    bid(s) { return clampBid(s, s.cost + 1); },
  },
  {
    id: 'marge', name: 'Marge', tag: 'margin', color: '#4fd8c4',
    blurb: 'Bids one under the ceiling and keeps the spread. Loses ties to hunger.',
    bid(s) { return clampBid(s, s.ceiling - 1); },
  },
  {
    id: 'taktik', name: 'Taktik', tag: 'adaptive', color: '#7aa8ff',
    blurb: 'Prices capacity scarcity: cheap early, dear when the tank runs low.',
    bid(s) { return taktikBid(s, 0.45); },
  },
  {
    id: 'zufall', name: 'Zufall-fix', tag: 'seeded random', color: '#ff7ab0',
    blurb: 'Seeded pseudo-random bid in the legal band. Same seed, same chaos.',
    bid(s) {
      const r = seededRandom(`zufall:${s.seed}:${s.leg}:${s.orderIndex}:${s.seat}`)();
      return clampBid(s, s.cost + 1 + Math.floor(r * Math.max(1, s.ceiling - s.cost)));
    },
  },
  {
    id: 'sniper', name: 'Sniper', tag: 'patient', color: '#b8e356',
    blurb: 'Passes thin orders, strikes cost+2 only when the ceiling is fat.',
    bid(s) {
      const spread = s.ceiling - s.cost;
      if (spread < 6 && s.ordersLeft > 6) return null;
      return clampBid(s, s.cost + 2);
    },
  },
  {
    id: 'ledger', name: 'Ledger', tag: 'value/unit', color: '#d9a0ff',
    blurb: 'Ranks orders by profit per capacity unit; guards its last 8 units.',
    bid(s) {
      const perUnit = (s.ceiling - s.cost) / s.size;
      if (s.capacityLeft <= 8 && perUnit < 2.2 && s.ordersLeft > 4) return null;
      const share = perUnit >= 2.5 ? 0.25 : 0.55;
      return clampBid(s, s.cost + Math.max(1, Math.round((s.ceiling - s.cost) * share)));
    },
  },
];

export function taktikBid(s, aggression) {
  const scarcity = s.capacityLeft / Math.max(1, s.ordersLeft);
  const pressure = Math.min(1, Math.max(0, 1.15 - scarcity));
  const share = Math.min(0.92, Math.max(0.08, aggression * pressure + (s.ordersLeft <= 5 ? -0.18 : 0)));
  return clampBid(s, s.cost + Math.max(1, Math.round((s.ceiling - s.cost) * share)));
}

export function botById(id) {
  return BOTS.find((b) => b.id === id) || BOTS[0];
}

// A versioned variant used by the version-comparison screen.
export function makeBotVersion(baseId, aggression) {
  const base = botById(baseId);
  return {
    id: `${baseId}-a${Math.round(aggression * 100)}`,
    name: `${base.name} v${aggression.toFixed(2)}`,
    color: base.color,
    bid(s) { return baseId === 'taktik' ? taktikBid(s, aggression) : base.bid(s); },
  };
}

// --- Duel -----------------------------------------------------------------
function playLeg(seed, orders, seat0Bot, seat1Bot, leg) {
  const cap = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  const rows = [];
  for (const order of orders) {
    const bids = [seat0Bot, seat1Bot].map((bot, seat) => {
      const state = {
        orderIndex: order.index, ordersLeft: ORDERS_PER_LEG - order.index,
        size: order.size, ceiling: order.ceiling, cost: order.cost,
        capacityLeft: cap[seat], opponentCapacityLeft: cap[1 - seat],
        score: score[seat], opponentScore: score[1 - seat],
        leg, seat, seed,
      };
      const raw = bot.bid(state);
      return clampBid(state, raw);
    });
    let winner = -1;
    if (bids[0] !== null && bids[1] !== null) winner = bids[0] <= bids[1] ? 0 : 1;
    else if (bids[0] !== null) winner = 0;
    else if (bids[1] !== null) winner = 1;
    let profit = 0;
    if (winner >= 0) {
      profit = bids[winner] - order.cost;
      cap[winner] -= order.size;
      score[winner] += profit;
    }
    rows.push({
      leg, index: order.index, size: order.size, ceiling: order.ceiling,
      cost: order.cost, bids, winner, profit,
      capacityAfter: [...cap], scoreAfter: [...score],
      why: explain(order, bids, winner),
    });
  }
  return { rows, score, capacity: cap };
}

export function explain(order, bids, winner) {
  const [a, b] = bids;
  if (winner === -1) return 'Both passed or could not carry it — order unfilled.';
  const w = bids[winner], l = bids[1 - winner];
  if (l === null) return `Only seat ${winner === 0 ? 'A' : 'B'} bid (${w}); uncontested win, +${w - order.cost}.`;
  if (a === b) return `Equal bids at ${w} — fixed seat priority gives it to seat A.`;
  return `${w} undercuts ${l} by ${l - w}; winner banks ${w} − cost ${order.cost} = +${w - order.cost}.`;
}

// Full duel: the same 30 orders twice, seats swapped in leg 2.
export function runDuel(seed, botA, botB) {
  const orders = makeOrders(seed);
  const leg1 = playLeg(seed, orders, botA, botB, 1);
  const leg2 = playLeg(seed, orders, botB, botA, 2);
  const totalA = leg1.score[0] + leg2.score[1];
  const totalB = leg1.score[1] + leg2.score[0];
  const log = {
    format: 'botarena-duel/v1', seed: String(seed),
    botA: botA.id, botB: botB.id, orders,
    legs: [leg1.rows, leg2.rows],
    totals: { a: totalA, b: totalB },
    winner: totalA === totalB ? 'draw' : totalA > totalB ? 'a' : 'b',
  };
  log.hash = duelLogHash(log);
  return log;
}

export function duelLogHash(log) {
  const core = JSON.stringify([log.seed, log.botA, log.botB, log.legs]);
  let h1 = hashString(core), h2 = hashString(core.split('').reverse().join(''));
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12);
}

export function verifyDuelLog(log) {
  return log && log.format === 'botarena-duel/v1' && duelLogHash(log) === log.hash;
}

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function importDuelLogJson(text) {
  const log = JSON.parse(text);
  if (!verifyDuelLog(log)) throw new Error('Hash mismatch: this log was edited or corrupted.');
  return log;
}

// Round-robin league: every pair, both seat orders are inside each duel.
export function runLeague(seed) {
  const table = BOTS.map((bot) => ({
    bot, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scored: 0,
  }));
  const byId = Object.fromEntries(table.map((r) => [r.bot.id, r]));
  for (let i = 0; i < BOTS.length; i++) {
    for (let j = i + 1; j < BOTS.length; j++) {
      const log = runDuel(`${seed}-${BOTS[i].id}-${BOTS[j].id}`, BOTS[i], BOTS[j]);
      const ra = byId[BOTS[i].id], rb = byId[BOTS[j].id];
      ra.played++; rb.played++;
      ra.scored += log.totals.a; rb.scored += log.totals.b;
      if (log.winner === 'draw') { ra.draws++; rb.draws++; ra.points++; rb.points++; }
      else if (log.winner === 'a') { ra.wins++; rb.losses++; ra.points += 3; }
      else { rb.wins++; ra.losses++; rb.points += 3; }
    }
  }
  return table.sort((x, y) => y.points - x.points || y.scored - x.scored);
}

// Version lab: X and Y face the same three opponents on the same seeds.
export function compareVersions(seed, versionX, versionY, opponentIds) {
  const runs = opponentIds.map((oppId) => {
    const opp = botById(oppId);
    const x = runDuel(seed, versionX, opp);
    const y = runDuel(seed, versionY, opp);
    const changed = [];
    for (let leg = 0; leg < 2; leg++) {
      for (let i = 0; i < ORDERS_PER_LEG; i++) {
        const rx = x.legs[leg][i], ry = y.legs[leg][i];
        if (rx.winner !== ry.winner || rx.bids[0] !== ry.bids[0]) {
          changed.push({ opponent: opp.name, leg: leg + 1, index: i, xBid: rx.bids[0], yBid: ry.bids[0], xWin: rx.winner === 0, yWin: ry.winner === 0 });
        }
      }
    }
    return { opponent: opp, x, y, changed };
  });
  const totalX = runs.reduce((n, r) => n + r.x.totals.a, 0);
  const totalY = runs.reduce((n, r) => n + r.y.totals.a, 0);
  return { runs, totalX, totalY, changed: runs.flatMap((r) => r.changed) };
}
