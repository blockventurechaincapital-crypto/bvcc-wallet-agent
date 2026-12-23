// What a call to one of Uniswap's position managers does to the wallet that makes it, or an error.
//
// v4 PositionManager: modifyLiquidities(unlockData, deadline), alone or last in a multicall after
// initializePool and/or a Permit2 permit. v3 NonfungiblePositionManager: mint, increaseLiquidity,
// decreaseLiquidity, collect and burn, alone or in a multicall with refundETH, unwrapWETH9 and
// sweepToken. Only the shapes app.uniswap.org sends are read (checked against 431 real calls and
// the requests it sent to this wallet); anything else is refused. Every offset, length and padding
// byte has to be what a standard ABI encoder writes, so there is one way to read a call.
//
// What the device can promise, and so shows:
//   - deposits: the most each currency can cost (the amount*Max / amount*Desired the manager
//     enforces), and the ETH sent with the call, whose unused part has to come back (SWEEP or
//     refundETH in the same call);
//   - withdrawals: the least each currency pays (the amount*Min the manager enforces), always to
//     this wallet;
//   - the position NFT stays with, or goes to, this wallet.
// A v4 call names the currencies it settles or takes, so the device can name them: when they are
// not the position's, the call cannot settle and reverts. A v3 call names no currency for an
// existing position: its amounts are shown in raw units, unless it unwraps and sweeps them.
// Mirrors src/bvcc_positions.c in the firmware; the host tests compare the two on the same inputs.
const NATIVE = "0x0000000000000000000000000000000000000000";
const MSG_SENDER = "0x0000000000000000000000000000000000000001";
const MAX_TRAILING = 64; // uniswap.org appends a short tag after the calldata
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;
const MIN_SQRT_PRICE = 4295128739n;
const MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342n;
const DYNAMIC_FEE = 0x800000n;
const MAX_LP_FEE = 1_000_000n;
const U128 = 1n << 128n;

const SEL = Object.freeze({
  MODIFY: 0xdd46508f, MULTICALL: 0xac9650d8, INITIALIZE: 0xf7020405, PERMIT_BATCH: 0x002a3e3a, PERMIT: 0x2b67b570,
  MINT: 0x88316456, INCREASE: 0x219f5d17, DECREASE: 0x0c49ccbe, COLLECT: 0xfc6f7865, BURN: 0x42966c68,
  REFUND_ETH: 0x12210e8a, UNWRAP_WETH9: 0x49404b7c, SWEEP_TOKEN: 0xdf2ab5bb,
});
// v4 periphery Actions
const A = Object.freeze({ INCREASE: 0x00, DECREASE: 0x01, MINT: 0x02, BURN: 0x03, SETTLE_PAIR: 0x0d, TAKE_PAIR: 0x11, CLOSE: 0x12, SWEEP: 0x14 });

const refuse = (why) => { throw new Error("Position manager: " + why); };
const padded = (n) => Math.ceil(n / 32) * 32;

class View {
  constructor(bytes) { this.bytes = bytes; }
  get length() { return this.bytes.length; }
  word(at) {
    if (at + 32 > this.bytes.length) refuse("truncated");
    let v = 0n;
    for (let i = 0; i < 32; i++) v = (v << 8n) | BigInt(this.bytes[at + i]);
    return v;
  }
  size(at) {
    const v = this.word(at);
    if (v > BigInt(this.bytes.length)) refuse("length out of range");
    return Number(v);
  }
  expect(at, value) { if (this.word(at) !== BigInt(value)) refuse("non-canonical encoding"); }
  address(at) {
    const v = this.word(at);
    if (v >> 160n) refuse("bad address");
    return "0x" + v.toString(16).padStart(40, "0");
  }
  uint(at, bits) {
    const v = this.word(at);
    if (v >> BigInt(bits)) refuse("value out of range");
    return v;
  }
  int24(at) {
    const v = this.word(at);
    const n = v >> 255n ? v - (1n << 256n) : v;
    if (n < -(1n << 23n) || n >= (1n << 23n)) refuse("value out of range");
    return Number(n);
  }
  blob(at) {
    const length = this.size(at);
    const end = at + 32 + padded(length);
    if (end > this.bytes.length) refuse("truncated");
    for (let i = at + 32 + length; i < end; i++) if (this.bytes[i] !== 0) refuse("non-zero padding");
    return { view: new View(this.bytes.subarray(at + 32, at + 32 + length)), end };
  }
  blobs(at, count) {
    this.expect(at, count);
    const base = at + 32;
    let next = 32 * count;
    const out = [];
    for (let i = 0; i < count; i++) {
      this.expect(base + 32 * i, next);
      const { view, end } = this.blob(base + next);
      out.push(view);
      next = end - base;
    }
    return { list: out, end: base + next };
  }
  ends(at) { if (at !== this.bytes.length) refuse("unexpected length"); }
  words(n) { if (this.bytes.length !== 32 * n) refuse("unexpected length"); }
}

const selectorOf = (bytes) => {
  if (bytes.length < 4) refuse("no function");
  return ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
};
const args = (bytes) => new View(bytes.subarray(4));
const lt = (a, b) => BigInt(a) < BigInt(b);

/** multicall(bytes[]): its calls, `trailing` bytes allowed after them. */
function multicallParts(data, trailing) {
  const v = args(data);
  v.expect(0, 0x20);
  const n = v.size(0x20);
  if (n < 1 || n > 4) refuse("bad multicall");
  const { list, end } = v.blobs(0x20, n);
  if (v.length - end > trailing) refuse("trailing data");
  return list.map((view) => view.bytes);
}

// ---------------------------------------------------------------- v4

function poolKey(v, at) {
  const currency0 = v.address(at), currency1 = v.address(at + 32);
  const fee = v.uint(at + 64, 24);
  const tickSpacing = v.int24(at + 96);
  const hooks = v.address(at + 128);
  if (!lt(currency0, currency1)) refuse("currencies out of order");
  if (fee !== DYNAMIC_FEE && fee > MAX_LP_FEE) refuse("bad fee");
  if (tickSpacing < 1 || tickSpacing > 32767) refuse("bad tick spacing");
  return { currency0, currency1, fee, tickSpacing, hooks };
}

const sameKey = (a, b) => a.currency0 === b.currency0 && a.currency1 === b.currency1 && a.fee === b.fee
  && a.tickSpacing === b.tickSpacing && a.hooks === b.hooks;

const toSelf = (address, self) => address === self || address === MSG_SENDER;

/** The bytes hookData of params whose head has `head` words; returns its length. */
function hookData(p, head) {
  p.expect(32 * (head - 1), 32 * head);
  const { view, end } = p.blob(32 * head);
  p.ends(end);
  return view.length;
}

function modifyLiquidities(data, value, self, trailing) {
  const v = args(data);
  v.expect(0, 0x40);
  const { view: u, end } = v.blob(0x40);
  if (v.length - end > trailing) refuse("trailing data");
  u.expect(0, 0x40);
  const { view: acts, end: e1 } = u.blob(0x40);
  u.expect(32, e1);
  const codes = [...acts.bytes];
  if (codes.length < 2 || codes.length > 4) refuse("bad action list");
  const { list: p, end: e2 } = u.blobs(e1, codes.length);
  u.ends(e2);
  const shape = codes.join(",");
  const out = { version: 4, value, tokenId: null, key: null, tickLower: null, tickUpper: null, liquidity: null,
    pay: null, receive: null, currencies: null, refund: false, hookDataBytes: 0, burns: false, owner: null };

  // The currencies a pair action or two CLOSE_CURRENCY name, in pool order.
  const pairOf = (i) => {
    if (codes[i] === A.SETTLE_PAIR) { p[i].words(2); return [p[i].address(0), p[i].address(32)]; }
    if (codes[i] === A.TAKE_PAIR) {
      p[i].words(3);
      if (!toSelf(p[i].address(64), self)) refuse("tokens paid to another address");
      return [p[i].address(0), p[i].address(32)];
    }
    p[i].words(1); p[i + 1].words(1);
    return [p[i].address(0), p[i + 1].address(0)];
  };
  const sweep = (i) => {
    p[i].words(2);
    if (p[i].address(0) !== NATIVE) refuse("only the native coin is swept");
    if (!toSelf(p[i].address(32), self)) refuse("refund to another address");
  };

  if (shape === "2,13" || shape === "2,13,20") {
    const m = p[0];
    out.action = "mint";
    out.key = poolKey(m, 0);
    out.tickLower = m.int24(160);
    out.tickUpper = m.int24(192);
    out.liquidity = m.word(224);
    out.pay = [m.uint(256, 128), m.uint(288, 128)];
    out.owner = m.address(320);
    out.hookDataBytes = hookData(m, 12);
    const { tickLower: lo, tickUpper: hi, key } = out;
    if (lo >= hi || lo < MIN_TICK || hi > MAX_TICK || lo % key.tickSpacing || hi % key.tickSpacing) refuse("bad tick range");
    if (!toSelf(out.owner, self)) refuse("position minted to another address");
    const [c0, c1] = pairOf(1);
    if (c0 !== key.currency0 || c1 !== key.currency1) refuse("settles other currencies");
    out.currencies = [c0, c1];
    out.refund = codes.length === 3;
    if (out.refund) sweep(2);
  } else if (["0,18,18", "0,18,18,20", "0,13", "0,13,20"].includes(shape)) {
    const m = p[0];
    m.expect(128, 0xa0);
    out.action = "increase";
    out.tokenId = m.word(0);
    out.liquidity = m.word(32);
    out.pay = [m.uint(64, 128), m.uint(96, 128)];
    out.hookDataBytes = hookData(m, 5);
    const pair = pairOf(1);
    if (!lt(pair[0], pair[1])) refuse("currencies out of order");
    out.currencies = pair;
    out.refund = codes[codes.length - 1] === A.SWEEP;
    if (out.refund) sweep(codes.length - 1);
  } else if (["1,17", "1,18,18", "3,17", "3,18,18"].includes(shape)) {
    const m = p[0];
    if (codes[0] === A.DECREASE) {
      out.tokenId = m.word(0);
      out.liquidity = m.word(32);
      out.receive = [m.uint(64, 128), m.uint(96, 128)];
      out.hookDataBytes = hookData(m, 5);
      out.action = out.liquidity === 0n ? "collect" : "decrease";
    } else {
      out.action = "burn";
      out.burns = true;
      out.tokenId = m.word(0);
      out.receive = [m.uint(32, 128), m.uint(64, 128)];
      out.hookDataBytes = hookData(m, 4);
    }
    const pair = pairOf(1);
    if (!lt(pair[0], pair[1])) refuse("currencies out of order");
    out.currencies = pair;
  } else {
    refuse("unsupported action list");
  }

  // ETH: only for a deposit of the native currency, with the unused part swept back. The web
  // sweeps in every pool of the native currency, also when no ETH is sent.
  const native = out.currencies[0] === NATIVE;
  if (out.pay) {
    if (out.refund && !native) refuse("refund of a currency the pool does not use");
    if (value > 0n && (!native || !out.refund)) refuse("ETH sent without a native deposit and its refund");
    if (native && out.pay[0] > 0n && value === 0n) refuse("native deposit without ETH sent");
  } else if (value !== 0n) {
    refuse("ETH sent to a withdrawal");
  }
  return out;
}

function initializePool(bytes) {
  const v = args(bytes);
  v.words(6);
  const key = poolKey(v, 0);
  const sqrtPrice = v.uint(160, 160);
  if (sqrtPrice < MIN_SQRT_PRICE || sqrtPrice >= MAX_SQRT_PRICE) refuse("bad starting price");
  return { key, sqrtPrice };
}

/** permit / permitBatch through the PositionManager: owner, spender and tokens. */
function permitCall(bytes, selector, self, manager) {
  const v = args(bytes);
  if (v.address(0) !== self) refuse("permit of another owner");
  const tokens = [];
  let spender, sigAt;
  const details = (at) => {
    tokens.push(v.address(at));
    v.uint(at + 32, 160); v.uint(at + 64, 48); v.uint(at + 96, 48);
  };
  if (selector === SEL.PERMIT) {
    details(32);
    spender = v.address(160);
    v.expect(224, 0x100);
    sigAt = 0x100;
  } else {
    v.expect(32, 0x60);
    // tuple (details[], spender, sigDeadline) at 0x60; its array right after its head
    v.expect(0x60, 0x60);
    spender = v.address(0x80);
    const n = v.size(0xc0);
    if (n < 1 || n > 2) refuse("bad permit");
    for (let i = 0; i < n; i++) details(0xe0 + 128 * i);
    sigAt = 0xe0 + 128 * n;
    v.expect(64, sigAt);
  }
  if (spender !== manager) refuse("permit for another spender");
  const { end } = v.blob(sigAt);
  v.ends(end);
  return tokens;
}

function decodeV4(data, value, self, manager) {
  const selector = selectorOf(data);
  if (selector === SEL.MODIFY) return { ...modifyLiquidities(data, value, self, MAX_TRAILING), init: null, permit: false };
  if (selector !== SEL.MULTICALL) refuse("unsupported function");
  const parts = multicallParts(data, MAX_TRAILING);
  if (parts.length < 2 || parts.length > 3) refuse("bad multicall");
  let init = null, permitTokens = null;
  for (const part of parts.slice(0, -1)) {
    const s = selectorOf(part);
    if (s === SEL.INITIALIZE && !init && !permitTokens) init = initializePool(part);
    else if ((s === SEL.PERMIT_BATCH || s === SEL.PERMIT) && !permitTokens) permitTokens = permitCall(part, s, self, manager);
    else refuse("unsupported multicall");
  }
  const last = parts[parts.length - 1];
  if (selectorOf(last) !== SEL.MODIFY) refuse("unsupported multicall");
  const out = modifyLiquidities(last, value, self, 0);
  if (init && (out.action !== "mint" || !sameKey(init.key, out.key))) refuse("initializes another pool");
  if (permitTokens) {
    if (!out.pay) refuse("permit for a withdrawal");
    for (const t of permitTokens) if (t === NATIVE || !out.currencies.includes(t)) refuse("permit for another token");
  }
  return { ...out, init: init ? init.sqrtPrice : null, permit: permitTokens !== null };
}

// ---------------------------------------------------------------- v3

function decodeV3(data, value, self, weth) {
  const parts = selectorOf(data) === SEL.MULTICALL ? multicallParts(data, MAX_TRAILING) : [data];
  const single = parts.length === 1 && parts[0] === data;
  const calls = parts.map((bytes) => {
    const s = selectorOf(bytes);
    const v = args(bytes);
    if (single && v.length > 0) {
      // A lone call may carry the trailing tag too.
      const words = { [SEL.MINT]: 11, [SEL.INCREASE]: 6, [SEL.DECREASE]: 5, [SEL.COLLECT]: 4, [SEL.BURN]: 1 }[s];
      if (words === undefined) refuse("unsupported function");
      if (v.length < 32 * words || v.length - 32 * words > MAX_TRAILING) refuse("unexpected length");
      return { s, v: new View(v.bytes.subarray(0, 32 * words)) };
    }
    return { s, v };
  });
  const shape = calls.map((c) => c.s);
  const out = { version: 3, value, tokenId: null, key: null, tickLower: null, tickUpper: null, liquidity: null,
    pay: null, receive: null, currencies: null, refund: false, hookDataBytes: 0, burns: false, owner: null,
    init: null, permit: false, collects: false, unwraps: false, raw: false };
  const id = (v) => {
    const tokenId = v.word(0);
    if (out.tokenId !== null && out.tokenId !== tokenId) refuse("more than one position");
    out.tokenId = tokenId;
  };
  const is = (...list) => shape.length === list.length && list.every((s, i) => shape[i] === s);
  const refundWith = (n) => {
    if (calls.length === n + 1) { calls[n].v.words(0); out.refund = true; }
    if (value > 0n && !out.refund) refuse("ETH sent without refundETH");
    if (out.refund && value === 0n) refuse("refundETH without ETH sent");
  };

  if (is(SEL.MINT) || is(SEL.MINT, SEL.REFUND_ETH)) {
    const v = calls[0].v;
    v.words(11);
    out.action = "mint";
    const token0 = v.address(0), token1 = v.address(32);
    if (!lt(token0, token1)) refuse("tokens out of order");
    out.key = { currency0: token0, currency1: token1, fee: v.uint(64, 24), tickSpacing: null, hooks: NATIVE };
    out.tickLower = v.int24(96);
    out.tickUpper = v.int24(128);
    if (out.tickLower >= out.tickUpper || out.tickLower < MIN_TICK || out.tickUpper > MAX_TICK) refuse("bad tick range");
    out.pay = [v.word(160), v.word(192)];
    out.owner = v.address(288);
    if (out.owner !== self) refuse("position minted to another address");
    out.currencies = [token0, token1];
    refundWith(1);
    if (value > 0n && token0 !== weth && token1 !== weth) refuse("ETH sent to a pool without WETH");
  } else if (is(SEL.INCREASE) || is(SEL.INCREASE, SEL.REFUND_ETH)) {
    const v = calls[0].v;
    v.words(6);
    out.action = "increase";
    id(v);
    out.pay = [v.word(32), v.word(64)];
    out.raw = true;
    refundWith(1);
  } else if (is(SEL.BURN)) {
    calls[0].v.words(1);
    out.action = "burn";
    out.burns = true;
    id(calls[0].v);
  } else {
    // [decreaseLiquidity] collect [unwrapWETH9 + sweepToken, either order] [burn]
    let i = 0;
    if (shape[0] === SEL.DECREASE) {
      const v = calls[0].v;
      v.words(5);
      id(v);
      out.liquidity = v.uint(32, 128);
      out.receive = [v.word(64), v.word(96)];
      i = 1;
    }
    if (shape[i] !== SEL.COLLECT) {
      if (i === 1 && calls.length === 1) { out.action = "decrease"; out.raw = true; return finishV3(out, value); }
      refuse("unsupported multicall");
    }
    const c = calls[i].v;
    c.words(4);
    id(c);
    c.uint(64, 128); c.uint(96, 128);
    out.collects = true;
    const recipient = c.address(32);
    i++;
    if (recipient === self) {
      out.raw = true;
    } else if (recipient === NATIVE) {
      // Collected into the manager, then unwrapped and swept to this wallet.
      const a = calls[i], b = calls[i + 1];
      if (!a || !b) refuse("collected tokens left in the manager");
      const unwrap = a.s === SEL.UNWRAP_WETH9 ? a : b.s === SEL.UNWRAP_WETH9 ? b : null;
      const sweepCall = a.s === SEL.SWEEP_TOKEN ? a : b.s === SEL.SWEEP_TOKEN ? b : null;
      if (!unwrap || !sweepCall) refuse("collected tokens left in the manager");
      unwrap.v.words(2);
      sweepCall.v.words(3);
      if (unwrap.v.address(32) !== self || sweepCall.v.address(64) !== self) refuse("tokens paid to another address");
      const token = sweepCall.v.address(0);
      if (token === weth || token === NATIVE) refuse("bad sweep");
      const mins = new Map([[weth, unwrap.v.word(0)], [token, sweepCall.v.word(32)]]);
      out.currencies = lt(weth, token) ? [weth, token] : [token, weth];
      out.unwraps = true;
      out.sweepMins = out.currencies.map((t) => mins.get(t));
      i += 2;
    } else {
      refuse("tokens paid to another address");
    }
    if (i === calls.length - 1 && shape[i] === SEL.BURN) {
      calls[i].v.words(1);
      id(calls[i].v);
      out.burns = true;
      i++;
    }
    if (i !== calls.length) refuse("unsupported multicall");
    out.action = out.liquidity === null ? (out.burns ? "burn" : "collect") : out.liquidity === 0n ? "collect" : "decrease";
    if (out.action === "burn" && out.liquidity === null) out.receive = null;
  }
  return finishV3(out, value);
}

function finishV3(out, value) {
  if (!out.pay && value !== 0n) refuse("ETH sent to a withdrawal");
  return out;
}

/**
 * `data`, `value`: the call. `version`: 4 or 3, from its target. `self`: the wallet (lowercase).
 * `manager`: the target (lowercase). `weth`: the chain's wrapped native token (lowercase).
 */
export function decodePositionCall(data, value, { version, self, manager, weth }) {
  if (value >= 1n << 256n) refuse("value out of range");
  return version === 4 ? decodeV4(data, value, self, manager) : decodeV3(data, value, self, weth);
}

// ---------------------------------------------------------------- prices

const TICK_FACTORS = [
  0xfff97272373d413259a46990580e213an, 0xfff2e50f5f656932ef12357cf3c7fdccn, 0xffe5caca7e10e4e61c3624eaa0941cd0n,
  0xffcb9843d60f6159c9db58835c926644n, 0xff973b41fa98c081472e6896dfb254c0n, 0xff2ea16466c96a3843ec78b326b52861n,
  0xfe5dee046a99a2a811c461f1969c3053n, 0xfcbe86c7900a88aedcffc83b479aa3a4n, 0xf987a7253ac413176f2b074cf7815e54n,
  0xf3392b0822b70005940c7a398e4b70f3n, 0xe7159475a2c29b7443b29c7fa6e889d9n, 0xd097f3bdfd2022b8845ad8f792aa5825n,
  0xa9f746462d870fdf8a65dc1f90e061e5n, 0x70d869a156d2a1b890bb3df62baf32f7n, 0x31be135f97d08fd981231505542fcfa6n,
  0x9aa508b5b7a84e1c677de54f3e99bc9n, 0x5d6af8dedb81196699c329225ee604n, 0x2216e584f5fa1ea926041bedfe98n,
  0x48a170391f7dc42444e8fa2n,
];

/** TickMath.getSqrtPriceAtTick: the exact Q64.96 square root price at `tick`. */
export function sqrtPriceAtTick(tick) {
  const abs = Math.abs(tick);
  if (abs > MAX_TICK) refuse("tick out of range");
  let ratio = abs & 1 ? 0xfffcb933bd6fad37aa2d162d1a594001n : 1n << 128n;
  for (let i = 0; i < TICK_FACTORS.length; i++) if (abs & (2 << i)) ratio = (ratio * TICK_FACTORS[i]) >> 128n;
  if (tick > 0) ratio = ((1n << 256n) - 1n) / ratio;
  return (ratio >> 32n) + (ratio % (1n << 32n) === 0n ? 0n : 1n);
}

const digits = (n) => n.toString().length;
const pow10 = (n) => 10n ** BigInt(n);

/** num/den with 6 significant digits, rounded half up; plain between 1e-6 and 1e12, else d.ddddde±x. */
export function formatSignificant(num, den) {
  if (num === 0n) return "0";
  let e = digits(num) - digits(den);
  const ge = (k) => (k >= 0 ? num >= den * pow10(k) : num * pow10(-k) >= den); // num/den >= 10^k
  while (ge(e + 1)) e++;
  while (!ge(e)) e--;
  const k = 5 - e;
  const n = k >= 0 ? num * pow10(k) : num;
  const d = k >= 0 ? den : den * pow10(-k);
  let q = (2n * n + d) / (2n * d);
  if (q === 1_000_000n) { q = 100_000n; e++; }
  const s = q.toString();
  const trim = (t) => (t.includes(".") ? t.replace(/0+$/, "").replace(/\.$/, "") : t);
  if (e >= 12 || e < -6) return trim(s[0] + "." + s.slice(1)) + "e" + (e < 0 ? "-" : "+") + Math.abs(e);
  if (e >= 5) return s + "0".repeat(e - 5);
  if (e >= 0) return trim(s.slice(0, e + 1) + "." + s.slice(e + 1));
  return trim("0." + "0".repeat(-e - 1) + s);
}

/** Price of currency0 in currency1 at a Q64.96 square root price, for their decimals. */
export function formatSqrtPrice(sqrtPrice, decimals0, decimals1) {
  return formatSignificant(sqrtPrice * sqrtPrice * pow10(decimals0), (1n << 192n) * pow10(decimals1));
}

/** The ticks nearest the ends of the price scale that `tickSpacing` allows. */
export function usableTicks(tickSpacing) {
  return [Math.ceil(MIN_TICK / tickSpacing) * tickSpacing, Math.floor(MAX_TICK / tickSpacing) * tickSpacing];
}
