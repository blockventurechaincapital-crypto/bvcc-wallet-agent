// What a call to Uniswap's Universal Router 2.1.2 can do to the wallet that makes it, or an error.
//
// The device may only state what the router guarantees. It does not follow the route; it bounds it:
//   - sold:   the router takes tokens from its caller only where a swap or a V4 payment says
//             payerIsUser, through Permit2 and up to a stated amount; and the call's own value.
//             All of it has to be one token.
//   - bought: what has to reach the caller or the call reverts: the minimum of each swap that pays
//             it directly, and of each SWEEP and UNWRAP_WETH to it. One token, too.
// Whatever happens in between only moves tokens the router already holds. Anything paid to a third
// address is refused, except the percentage an app may keep (PAY_PORTION), which is shown.
// Every command, offset and padding byte has to be what a standard ABI encoder writes, so there is
// one way to read a call. Read against the verified source: Dispatcher, V3SwapRouter,
// V2SwapRouter, V4Router, DeltaResolver and Payments.
// Mirrors src/bvcc_router.c in the firmware; the host tests compare the two on the same inputs.
const ONE = 1n;
const NATIVE = "0x0000000000000000000000000000000000000000";
const MSG_SENDER = "0x0000000000000000000000000000000000000001";
const ADDRESS_THIS = "0x0000000000000000000000000000000000000002";
const U128 = ONE << 128n;
const CONTRACT_BALANCE = ONE << 255n; // "all the router holds"
const MAX_COMMANDS = 12;
const MAX_ACTIONS = 12;
const MAX_HOPS = 6;
const MAX_DELIVERIES = 4; // tokens
const MAX_LOOSE = 8; // tokens
const MAX_APP_FEE_PPM = 30_000n; // 3 %
/** uniswap.org appends a short tag after the calldata; the router never reads it. */
const MAX_TRAILING = 64;

const refuse = (why) => { throw new Error("Universal Router: " + why); };
const padded = (n) => Math.ceil(n / 32) * 32;

/** ABI words of a byte range; every read is checked against its end. */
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
  flag(at) {
    const v = this.word(at);
    if (v > 1n) refuse("bad flag");
    return v === 1n;
  }
  /** `bytes` at `at`: its content and where the next element starts. */
  blob(at) {
    const length = this.size(at);
    const end = at + 32 + padded(length);
    if (end > this.bytes.length) refuse("truncated");
    for (let i = at + 32 + length; i < end; i++) if (this.bytes[i] !== 0) refuse("non-zero padding");
    return { view: new View(this.bytes.subarray(at + 32, at + 32 + length)), end };
  }
  /** `bytes[]` at `at`, its elements laid out one after another. */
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
}

const path3Address = (bytes, at) => {
  let s = "0x";
  for (let i = 0; i < 20; i++) s += bytes[at + i].toString(16).padStart(2, "0");
  return s;
};

const amount = (v) => {
  if (v >= U128) refuse("amount out of range");
  return v;
};

/** V3 exact in (0x00) or out (0x01): an exact-output path runs backwards. */
function swapV3(v, exactOut) {
  v.expect(96, 0xc0);
  const { view: path, end } = v.blob(0xc0);
  const hops = (path.length - 20) / 23;
  if (!Number.isInteger(hops) || hops < 1 || hops > MAX_HOPS) refuse("bad V3 path");
  v.expect(160, end);
  const prices = v.size(end);
  if (prices !== 0 && prices !== hops) refuse("bad V3 price list");
  v.ends(end + 32 + 32 * prices);
  const first = path3Address(path.bytes, 0), last = path3Address(path.bytes, path.length - 20);
  return swapAmounts(v, exactOut, exactOut ? last : first, exactOut ? first : last);
}

/** V2 exact in (0x08). The router does not check what its exact output (0x09) delivers. */
function swapV2(v) {
  v.expect(96, 0xc0);
  const n = v.size(0xc0);
  if (n < 2 || n > MAX_HOPS + 1) refuse("bad V2 path");
  const end = 0xc0 + 32 + 32 * n;
  for (let i = 0; i < n; i++) v.address(0xc0 + 32 + 32 * i);
  v.expect(160, end);
  const prices = v.size(end);
  if (prices !== 0 && prices !== n - 1) refuse("bad V2 price list");
  v.ends(end + 32 + 32 * prices);
  return swapAmounts(v, false, v.address(0xc0 + 32), v.address(end - 32));
}

/** (recipient, amountIn, amountOutMin, ...) or (recipient, amountOut, amountInMax, ...). */
function swapAmounts(v, exactOut, tokenIn, tokenOut) {
  if (tokenIn === NATIVE || tokenOut === NATIVE || tokenIn === tokenOut) refuse("bad token");
  return { recipient: v.address(0), sold: v.word(exactOut ? 64 : 32), min: amount(v.word(exactOut ? 32 : 64)),
    userPays: v.flag(128), tokenIn, tokenOut };
}

/** V4 swaps: `known` says whether `sold` is stated or is what the router was credited with (0). */
function v4Single(v, exactOut) {
  v.expect(0, 0x20);
  const c0 = v.address(32), c1 = v.address(64);
  if (v.word(96) >> 24n) refuse("bad pool fee");
  v.address(160);
  const zeroForOne = v.flag(192);
  v.expect(320, 0x140);
  v.ends(v.blob(352).end);
  return v4Amounts(zeroForOne ? c0 : c1, zeroForOne ? c1 : c0, v.word(224), v.word(256), exactOut);
}

function v4Path(v, exactOut) {
  v.expect(0, 0x20);
  const at = 32; // the struct
  v.expect(at + 32, 0xa0);
  const hops = v.size(at + 0xa0);
  if (hops < 1 || hops > MAX_HOPS) refuse("bad V4 path");
  const base = at + 0xa0 + 32;
  let next = 32 * hops;
  let first = NATIVE, last = NATIVE;
  for (let i = 0; i < hops; i++) {
    v.expect(base + 32 * i, next);
    const key = base + next;
    last = v.address(key);
    if (i === 0) first = last;
    if (v.word(key + 32) >> 24n) refuse("bad pool fee");
    v.address(key + 96);
    v.expect(key + 128, 0xa0);
    next = v.blob(key + 160).end - base;
  }
  v.expect(at + 64, base + next - at);
  const prices = v.size(base + next);
  if (prices !== 0 && prices !== hops) refuse("bad V4 price list");
  v.ends(base + next + 32 + 32 * prices);
  const own = v.address(at); // currencyIn, or currencyOut of an exact-output swap
  return v4Amounts(exactOut ? first : own, exactOut ? own : last, v.word(at + 96), v.word(at + 128), exactOut);
}

function v4Amounts(tokenIn, tokenOut, specified, limit, exactOut) {
  if (tokenIn === tokenOut) refuse("bad token");
  amount(specified);
  amount(limit);
  return exactOut ? { tokenIn, tokenOut, sold: limit, known: true, min: specified }
    : { tokenIn, tokenOut, sold: specified, known: specified !== 0n, min: limit };
}

/**
 * What `execute(bytes commands, bytes[] inputs, uint256 deadline)` can do to `self`:
 * { tokenIn, amountIn, tokenOut, amountOutMin, exactOut, permit, appFeePpm, bvccFeePpm, bvccFeeOfOut },
 * with NATIVE for the chain's coin: at most amountIn leaves and at least amountOutMin arrives, or the
 * call reverts. `data` starts with the selector; `weth` is the chain's wrapped coin; `router` the
 * contract called; `feeWallet` the account's fee wallet, if any: of appFeePpm, bvccFeePpm is what the
 * router pays it, and bvccFeeOfOut whether all of that is paid in tokenOut.
 */
export function decodeUniversalRouterSwap(data, value, { self, weth, router, feeWallet = null }) {
  const v = new View(data.subarray(4));
  v.expect(0, 0x60);
  const { view: commands, end } = v.blob(0x60);
  v.expect(32, end);
  const n = commands.length;
  if (n < 1 || n > MAX_COMMANDS) refuse("bad command list");
  const { list, end: last } = v.blobs(end, n);
  if (v.length - last > MAX_TRAILING) refuse("trailing data");
  amount(value);

  let tokenIn = value > 0n ? NATIVE : null;
  let sold = value;
  let exactOut = false, permit = null, appFeePpm = 0n, swaps = 0;
  let bvccFeePpm = 0n, bvccToken = null, bvccMixed = false;
  const delivered = []; // what must reach the wallet: { token, min, bought }
  const loose = new Set(); // tokens put in the router that nothing has used or sent on yet
  const park = (token) => {
    loose.add(token);
    if (loose.size > MAX_LOOSE) refuse("too many tokens");
  };
  const takes = (token, most) => {
    if (tokenIn !== null && tokenIn !== token) refuse("more than one token sold");
    tokenIn = token;
    sold = amount(sold + amount(most));
  };
  const gives = (token, min, bought) => {
    let d = delivered.find((x) => x.token === token);
    if (!d) {
      if (delivered.length === MAX_DELIVERIES) refuse("too many tokens");
      delivered.push(d = { token, min: 0n, bought: false });
    }
    d.min = amount(d.min + amount(min));
    d.bought ||= bought;
  };
  /** True if `recipient` is the wallet, false if it is the router; anyone else is refused. */
  const toWallet = (recipient) => {
    if (recipient === self || recipient === MSG_SENDER) return true;
    if (recipient !== ADDRESS_THIS) refuse("pays another address");
    return false;
  };
  const appFee = (ppm) => {
    appFeePpm += ppm;
    if (appFeePpm > MAX_APP_FEE_PPM) refuse("app fee above 3%");
  };
  // A portion of `token` the router pays to `recipient`: the account's fee wallet is told apart.
  const portion = (token, recipient, ppm) => {
    appFee(ppm);
    if (feeWallet !== null && recipient === feeWallet) {
      bvccFeePpm += ppm;
      if (bvccToken !== null && bvccToken !== token) bvccMixed = true;
      bvccToken = token;
    }
  };

  const swapV4 = (p) => {
    p.expect(0, 0x40);
    const { view: actions, end: at } = p.blob(0x40);
    p.expect(32, at);
    if (actions.length < 1 || actions.length > MAX_ACTIONS) refuse("bad V4 actions");
    const { list: params, end: stop } = p.blobs(at, actions.length);
    p.ends(stop);
    const legs = params.map((q, i) => {
      const a = actions.bytes[i];
      return a === 0x06 || a === 0x08 ? v4Single(q, a === 0x08) : a === 0x07 || a === 0x09 ? v4Path(q, a === 0x09) : null;
    });
    params.forEach((q, i) => {
      const a = actions.bytes[i];
      if (legs[i]) {
        swaps++;
        if (a >= 0x08) exactOut = true;
        return;
      }
      const token = q.address(0);
      if (a === 0x0b || a === 0x0c) { // SETTLE(currency, amount, payerIsUser), SETTLE_ALL(currency, max)
        q.ends(a === 0x0b ? 96 : 64);
        if (a === 0x0b && !q.flag(64)) { // with what the router holds
          loose.delete(token);
          return;
        }
        if (token === NATIVE) { // never pulled from the wallet: it is the call's value
          loose.delete(token);
          return;
        }
        const stated = q.word(32);
        // The debt in `token` is what the swaps of this command sell of it, and what is taken of
        // it by amount: the PoolManager lends whatever was not bought.
        const debt = legs.filter((l) => l?.tokenIn === token);
        const bounded = debt.every((l) => l.known);
        const most = debt.reduce((sum, l) => sum + l.sold, 0n)
          + params.reduce((sum, t, k) => (actions.bytes[k] === 0x0e && t.address(0) === token ? sum + amount(t.word(64)) : sum), 0n);
        if (a === 0x0b) {
          if (stated === CONTRACT_BALANCE) refuse("pays the router's balance from the wallet");
          if (stated === 0n && !bounded) refuse("payment without a limit");
          takes(token, stated === 0n ? most : stated);
        } else {
          takes(token, bounded && most < stated ? most : stated);
        }
      } else if (a === 0x0e || a === 0x0f || a === 0x10) { // TAKE(currency, recipient, amount), TAKE_ALL(currency, min), TAKE_PORTION(currency, recipient, bips)
        q.ends(a === 0x0f ? 64 : 96);
        const before = legs.slice(0, i).filter((l) => l?.tokenOut === token);
        if (a === 0x10) {
          const to = q.address(32);
          if (q.word(64) > 10_000n) refuse("bad app fee");
          portion(token, to, q.word(64) * 100n);
          before.forEach((l) => { l.min -= (l.min * q.word(64) + 9_999n) / 10_000n; });
          return;
        }
        const stated = amount(q.word(a === 0x0e ? 64 : 32));
        const bought = before.reduce((sum, l) => amount(sum + l.min), 0n);
        let min = stated;
        // All the credit: what the swaps before it bought, unless another swap spends it.
        if ((a === 0x0f || stated === 0n) && !legs.some((l) => l?.tokenIn === token) && bought > min) min = bought;
        before.forEach((l) => { l.min = 0n; }); // no longer there for a later TAKE
        if (a === 0x0f || toWallet(q.address(32))) gives(token, min, true);
        else park(token);
      } else {
        refuse("unsupported V4 action");
      }
    });
  };

  list.forEach((p, i) => {
    const command = commands.bytes[i]; // 0x80, "may fail", is not among the accepted ones
    if (command === 0x00 || command === 0x01 || command === 0x08) {
      const out = command === 0x01;
      const leg = command === 0x08 ? swapV2(p) : swapV3(p, out);
      swaps++;
      exactOut ||= out;
      if (leg.userPays) {
        if (leg.sold === 0n || leg.sold >= U128) refuse("payment without a limit");
        takes(leg.tokenIn, leg.sold);
      } else {
        loose.delete(leg.tokenIn);
      }
      if (toWallet(leg.recipient)) gives(leg.tokenOut, leg.min, true);
      else park(leg.tokenOut);
    } else if (command === 0x10) {
      swapV4(p);
    } else if (command === 0x0b) { // WRAP_ETH(recipient, amount): the call's value, inside the router
      p.ends(64);
      if (toWallet(p.address(0))) refuse("wraps to the wallet");
      p.word(32);
      loose.delete(NATIVE);
      park(weth);
    } else if (command === 0x0c) { // UNWRAP_WETH(recipient, min)
      p.ends(64);
      loose.delete(weth);
      if (toWallet(p.address(0))) gives(NATIVE, p.word(32), false);
      else park(NATIVE);
    } else if (command === 0x04) { // SWEEP(token, recipient, min)
      p.ends(96);
      if (!toWallet(p.address(32))) refuse("sweeps to the router");
      loose.delete(p.address(0));
      gives(p.address(0), p.word(64), false);
    } else if (command === 0x06 || command === 0x07) { // PAY_PORTION(token, recipient, bips or 1e18ths)
      p.ends(96);
      const token = p.address(0), to = p.address(32);
      const whole = command === 0x06 ? 10_000n : 10n ** 18n;
      if (p.word(64) > whole) refuse("bad app fee");
      portion(token, to, (p.word(64) * 1_000_000n + whole - 1n) / whole);
    } else if (command === 0x0a) { // PERMIT2_PERMIT: one this wallet signed, for this router
      if (permit !== null) refuse("two permits");
      p.expect(192, 0xe0);
      permit = p.address(0);
      for (const at of [32, 64, 96, 160]) p.word(at);
      if (p.address(128) !== router) refuse("permit for another spender");
      p.ends(p.blob(0xe0).end);
    } else {
      refuse("unsupported command");
    }
  });
  if (swaps === 0) refuse("no swap");
  if (loose.size) refuse("tokens left in the router"); // whoever calls it next could take them
  if (tokenIn === null || sold === 0n) refuse("nothing sold");
  if (permit !== null && permit !== tokenIn) refuse("permit for another token");
  // What it buys: the one token with a minimum; without any, the one token a swap pays out.
  const others = delivered.filter((d) => d.token !== tokenIn);
  const sure = others.filter((d) => d.min > 0n);
  const bought = sure.length ? sure : others.filter((d) => d.bought || others.length === 1);
  if (bought.length !== 1) refuse(bought.length ? "more than one token bought" : "nothing reaches the wallet");
  return { tokenIn, amountIn: sold, tokenOut: bought[0].token, amountOutMin: bought[0].min, exactOut, permit: permit !== null, appFeePpm,
    bvccFeePpm, bvccFeeOfOut: bvccToken !== null && !bvccMixed && bvccToken === bought[0].token };
}
