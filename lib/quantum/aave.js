// What a call to Aave V3 does to the wallet that makes it, or an error.
//
// Pool: supply, supplyWithPermit, withdraw, borrow, repay, repayWithPermit, repayWithATokens,
// setUserUseReserveAsCollateral and setUserEMode; on Arbitrum One also the compact L2Pool forms of
// them, which name the reserve by its id (app.aave.com sends withdraw, repay and the collateral
// switch that way there). WrappedTokenGateway: depositETH, withdrawETH, borrowETH and repayETH, the
// native coin's side of the Pool. The wrapped native coin's variable debt token: approveDelegation,
// the allowance borrowETH needs. Only these calls are read (checked against 1,672 real Arbitrum One
// calls and the requests app.aave.com sent to a BVCC wallet); anything else is refused. Every word
// has to be what a standard ABI encoder writes, and every unused bit of a compact argument zero,
// so there is one way to read a call.
//
// What the device can promise, and so shows:
//   - supply and repay: the amount that leaves the wallet (repay: at most its debt; repayETH:
//     the coin sent, the unused part coming back to the wallet);
//   - withdraw and borrow: the amount that reaches the wallet, always this wallet;
//   - deposits, debts and collateral switches are always this wallet's own (onBehalfOf);
//   - the variable rate (the only one Aave V3.2 and later lends at).
// Mirrors src/bvcc_aave.c in the firmware; the host tests compare the two on the same inputs.
const NATIVE = "0x0000000000000000000000000000000000000000";
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_UINT128 = (1n << 128n) - 1n;
const VARIABLE_RATE = 2n;

/**
 * Aave V3 on each network: the Pool, the WrappedTokenGateway, and the wrapped native coin's aToken
 * (its symbol: 18 decimals, as the coin) and variable debt token (bgd-labs/aave-address-book; checked on chain on 2026-12-17: the Pool is
 * its addresses provider's, the gateway wraps the network's native coin, both tokens belong to that
 * Pool and that coin).
 */
export const AAVE_MARKETS = Object.freeze([
  { chain: 1, pool: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2", gateway: "0xd01607c3c5ecaba394d8be377a08590149325722",
    aToken: "0x4d5f47fa6a74757f35c14fd3a6ef8e3c9bc514e8", aTokenSymbol: "aEthWETH", debtToken: "0xea51d7853eefb32b6ee06b1c12e6dcca88be0ffe", debtSymbol: "variableDebtEthWETH" },
  { chain: 42161, pool: "0x794a61358d6845594f94dc1db02a252b5b4814ad", gateway: "0x5283beced7adf6d003225c13896e536f2d4264ff",
    aToken: "0xe50fa9b3c56ffb159cb0fca61f5c9d750e8128c8", aTokenSymbol: "aArbWETH", debtToken: "0x0c84331e39d6658cd6e6b9ba04736cc4c4734351", debtSymbol: "variableDebtArbWETH" },
  { chain: 8453, pool: "0xa238dd80c259a72e81d7e4664a9801593f98d1c5", gateway: "0xa0d9c1e9e48ca30c8d8c3b5d69ff5dc1f6dffc24",
    aToken: "0xd4a0e0b9149bcee3c920d2e00b5de09138fd8bb7", aTokenSymbol: "aBasWETH", debtToken: "0x24e6e0795b3c7c71d965fcc4f371803d1c1dca1e", debtSymbol: "variableDebtBasWETH" },
  { chain: 56, pool: "0x6807dc923806fe8fd134338eabca509979a7e0cb", gateway: "0x0c2c95b24529664fe55d4437d7a31175cfe6c4f7",
    aToken: "0x9b00a09492a626678e5a3009982191586c444df9", aTokenSymbol: "aBnbWBNB", debtToken: "0x0e76414d433ddfe8004d2a7505d218874875a996", debtSymbol: "variableDebtBnbWBNB" },
  { chain: 137, pool: "0x794a61358d6845594f94dc1db02a252b5b4814ad", gateway: "0xbc302053db3aa514a3c86b9221082f162b91ad63",
    aToken: "0x6d80113e533a2c0fe82eabd35f1875dcea89ea97", aTokenSymbol: "aPolWMATIC", debtToken: "0x4a1c3ad6ed28a636ee1751c69071f6be75deb8b8", debtSymbol: "variableDebtPolWMATIC" },
  { chain: 421614, pool: "0xbfc91d59fdaa134a4ed45f7b584caf96d7792eff", gateway: "0x20040a64612555042335926d72b4e5f667a67fa1",
    aToken: "0xf5f17ebe81e516dc7cb38d61908ec252f150ce60", aTokenSymbol: "aArbSepWETH", debtToken: "0x372eb464296d8d78acaa462b41eaaf2d3663dad3", debtSymbol: "variableDebtArbSepWETH" },
]);

/**
 * The reserve of each id of the Arbitrum One Pool (getReserveAddressById, 0 to 20, read on
 * 2026-12-17), which its compact calls name. Aave hands an id out once; it could only change if
 * governance dropped a reserve and listed another in its place.
 */
export const ARBITRUM_RESERVES = Object.freeze([
  "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", "0xf97f4df75117a78c1a5a0dbb814af92458539fb4", "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8",
  "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
  "0xba5ddd1f9d7f570dc94a51479a000e3bce967196", "0xd22a58f79e9481d1a88e00c343885a588b34b68b", "0x5979d7b546e38e414f7e9822514be443a4800529",
  "0x3f56e0c36d275367b8c502090edf38289b3dea0d", "0xec70dcb4a1efa46b8f2d97c310c9c4790ba5ffa8", "0x93b346b6bc2548da6a1e7d98e9a421b42541425b",
  "0xaf88d065e77c8cc2239327c5edb3a432268e5831", "0x17fc002b466eec40dae837fc4be5c67993ddbd6f", "0x912ce59144191c1204e64559fe8253a0e49e6548",
  "0x35751007a407ca6feffe80b3cb397736d2cf4dbe", "0x7dff72693f6a4149b17e7c6314655f6a9f7c8b33", "0x2416092f143378750bb29b79ed961ab195cceea5",
  "0x4186bfc76e2e237523cbc30fd220fe055156b41f", "0x6c84a8f1c29108f47a79964b5fe888d4f4d0de40", "0x004b506865409877c9fa29bfb1eba929984b9bbc",
]);
const COMPACT_CHAIN = 42161;

const SEL = Object.freeze({
  SUPPLY: 0x617ba037, SUPPLY_PERMIT: 0x02c205f0, WITHDRAW: 0x69328dec, BORROW: 0xa415bcad, REPAY: 0x573ade81,
  REPAY_PERMIT: 0xee3e210b, REPAY_ATOKENS: 0x2dad97d4, COLLATERAL: 0x5a3b74b9, EMODE: 0x28530a47,
  // L2Pool, one packed word (CalldataLogic)
  C_SUPPLY: 0xf7a73840, C_SUPPLY_PERMIT: 0x680dd47c, C_WITHDRAW: 0x8e19899e, C_BORROW: 0xd5eed868, C_REPAY: 0x563dd613,
  C_REPAY_PERMIT: 0x94b576de, C_REPAY_ATOKENS: 0xdc7c0bff, C_COLLATERAL: 0x4d013f03,
  // WrappedTokenGateway (V3.2 and later; Arbitrum Sepolia's older one takes a rate mode)
  DEPOSIT_ETH: 0x474cf53d, WITHDRAW_ETH: 0x80500d20, BORROW_ETH: 0xe74f7b85, BORROW_ETH_MODE: 0x66514c97,
  REPAY_ETH: 0xbcc3c255, REPAY_ETH_MODE: 0x02c5fcf8,
  APPROVE_DELEGATION: 0xc04a8a10,
});

const refuse = (why) => { throw new Error("Aave: " + why); };
const lower = (a) => a.toLowerCase();

/** The Aave market of a network, or null. */
export function aaveMarket(chainId) {
  return AAVE_MARKETS.find((m) => m.chain === chainId) ?? null;
}

/** "pool", "gateway" or "debt" for an Aave contract of the network the device reads, else null. */
export function aaveRole(chainId, address) {
  const m = aaveMarket(chainId);
  if (!m) return null;
  const a = lower(address);
  return a === m.pool ? "pool" : a === m.gateway ? "gateway" : a === m.debtToken ? "debt" : null;
}

class Args {
  constructor(data, words) {
    if (data.length !== 4 + 32 * words) refuse("unexpected length");
    this.data = data;
  }
  word(i) {
    let v = 0n;
    for (let k = 0; k < 32; k++) v = (v << 8n) | BigInt(this.data[4 + 32 * i + k]);
    return v;
  }
  uint(i, bits) {
    const v = this.word(i);
    if (v >> BigInt(bits)) refuse("value out of range");
    return v;
  }
  address(i) { return "0x" + this.uint(i, 160).toString(16).padStart(40, "0"); }
  mine(i, self) { if (this.address(i) !== self) refuse("for another address"); }
  variable(i) { if (this.word(i) !== VARIABLE_RATE) refuse("only the variable rate"); }
}

/** A compact L2Pool argument: its fields from the low bits up; every bit above `used` is zero. */
function packed(word, used) {
  if (word >> BigInt(used)) refuse("non-zero unused bits");
  const id = Number(word & 0xffffn);
  if (id >= ARBITRUM_RESERVES.length) refuse("unknown reserve id");
  return { asset: ARBITRUM_RESERVES[id], amount: (word >> 16n) & MAX_UINT128, at: (shift, bits) => (word >> BigInt(shift)) & ((1n << BigInt(bits)) - 1n) };
}

const result = (fields) => ({
  action: null, native: false, asset: null, amount: 0n, all: false, sent: 0n, permit: false, withATokens: false,
  enable: false, category: 0, delegatee: null, compact: false, ...fields,
});

/**
 * Reads a call to the Aave contract `role` of network `chainId` (aaveRole). `data`: the call's
 * data, selector included; `value`: the native coin sent with it; `self`: the calling wallet,
 * lowercase. Returns what it does, or throws.
 */
export function decodeAaveCall(data, value, { chainId, role, self }) {
  const m = aaveMarket(chainId);
  if (!m || !role) refuse("not an Aave contract");
  if (data.length < 4) refuse("no function");
  if (value >= 1n << 256n) refuse("value out of range");
  const selector = ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) >>> 0;
  if (role === "debt") {
    if (selector !== SEL.APPROVE_DELEGATION) refuse("unknown function");
    if (value !== 0n) refuse("coin sent to a token");
    const a = new Args(data, 2);
    return result({ action: "delegate", delegatee: a.address(0), amount: a.word(1) });
  }
  if (role === "gateway") return gatewayCall(selector, data, value, m, self);
  if (value !== 0n) refuse("coin sent to the Pool");
  const compact = chainId === COMPACT_CHAIN;
  switch (selector) {
    case SEL.SUPPLY: {
      const a = new Args(data, 4);
      a.mine(2, self); a.uint(3, 16);
      return result({ action: "supply", asset: a.address(0), amount: a.word(1) });
    }
    case SEL.SUPPLY_PERMIT: {
      const a = new Args(data, 8);
      a.mine(2, self); a.uint(3, 16); a.uint(5, 8);
      return result({ action: "supply", asset: a.address(0), amount: a.word(1), permit: true });
    }
    case SEL.WITHDRAW: {
      const a = new Args(data, 3);
      a.mine(2, self);
      const amount = a.word(1);
      return result({ action: "withdraw", asset: a.address(0), amount, all: amount === MAX_UINT256 });
    }
    case SEL.BORROW: {
      const a = new Args(data, 5);
      a.variable(2); a.uint(3, 16); a.mine(4, self);
      return result({ action: "borrow", asset: a.address(0), amount: a.word(1) });
    }
    case SEL.REPAY: {
      const a = new Args(data, 4);
      a.variable(2); a.mine(3, self);
      const amount = a.word(1);
      return result({ action: "repay", asset: a.address(0), amount, all: amount === MAX_UINT256 });
    }
    case SEL.REPAY_PERMIT: {
      const a = new Args(data, 8);
      a.variable(2); a.mine(3, self); a.uint(5, 8);
      const amount = a.word(1);
      return result({ action: "repay", asset: a.address(0), amount, all: amount === MAX_UINT256, permit: true });
    }
    case SEL.REPAY_ATOKENS: {
      const a = new Args(data, 3);
      a.variable(2);
      const amount = a.word(1);
      return result({ action: "repay", asset: a.address(0), amount, all: amount === MAX_UINT256, withATokens: true });
    }
    case SEL.COLLATERAL: {
      const a = new Args(data, 2);
      return result({ action: "collateral", asset: a.address(0), enable: a.uint(1, 1) === 1n });
    }
    case SEL.EMODE: {
      const a = new Args(data, 1);
      return result({ action: "emode", category: Number(a.uint(0, 8)) });
    }
  }
  if (!compact) refuse("unknown function");
  // Compact calls act for msg.sender: this wallet.
  switch (selector) {
    case SEL.C_SUPPLY: {
      const p = packed(new Args(data, 1).word(0), 160);
      return result({ action: "supply", asset: p.asset, amount: p.amount, compact: true });
    }
    case SEL.C_SUPPLY_PERMIT: {
      const p = packed(new Args(data, 3).word(0), 200); // referral, 32-bit deadline and v above the amount
      return result({ action: "supply", asset: p.asset, amount: p.amount, permit: true, compact: true });
    }
    case SEL.C_WITHDRAW: {
      const p = packed(new Args(data, 1).word(0), 144);
      const all = p.amount === MAX_UINT128;
      return result({ action: "withdraw", asset: p.asset, amount: all ? MAX_UINT256 : p.amount, all, compact: true });
    }
    case SEL.C_BORROW: {
      const p = packed(new Args(data, 1).word(0), 168);
      if (p.at(144, 8) !== VARIABLE_RATE) refuse("only the variable rate");
      return result({ action: "borrow", asset: p.asset, amount: p.amount, compact: true });
    }
    case SEL.C_REPAY: case SEL.C_REPAY_ATOKENS: case SEL.C_REPAY_PERMIT: {
      const permit = selector === SEL.C_REPAY_PERMIT;
      const p = packed(new Args(data, permit ? 3 : 1).word(0), permit ? 192 : 152); // permit: 32-bit deadline and v
      if (p.at(144, 8) !== VARIABLE_RATE) refuse("only the variable rate");
      const all = p.amount === MAX_UINT128;
      return result({ action: "repay", asset: p.asset, amount: all ? MAX_UINT256 : p.amount, all, permit,
        withATokens: selector === SEL.C_REPAY_ATOKENS, compact: true });
    }
    case SEL.C_COLLATERAL: {
      const p = packed(new Args(data, 1).word(0), 17);
      return result({ action: "collateral", asset: p.asset, enable: p.at(16, 1) === 1n, compact: true });
    }
  }
  return refuse("unknown function");
}

/** WrappedTokenGateway calls: the native coin supplied, withdrawn, borrowed or repaid. */
function gatewayCall(selector, data, value, m, self) {
  const pool = (a) => { if (a.address(0) !== m.pool) refuse("another pool"); };
  switch (selector) {
    case SEL.DEPOSIT_ETH: {
      const a = new Args(data, 3);
      pool(a); a.mine(1, self); a.uint(2, 16);
      if (value === 0n) refuse("nothing supplied");
      return result({ action: "supply", native: true, asset: NATIVE, amount: value, sent: value });
    }
    case SEL.WITHDRAW_ETH: {
      const a = new Args(data, 3);
      pool(a); a.mine(2, self);
      if (value !== 0n) refuse("coin sent to a withdrawal");
      const amount = a.word(1);
      return result({ action: "withdraw", native: true, asset: NATIVE, amount, all: amount === MAX_UINT256 });
    }
    case SEL.BORROW_ETH: case SEL.BORROW_ETH_MODE: {
      const mode = selector === SEL.BORROW_ETH_MODE;
      const a = new Args(data, mode ? 4 : 3);
      pool(a);
      if (mode) a.variable(2);
      a.uint(mode ? 3 : 2, 16);
      if (value !== 0n) refuse("coin sent to a borrow");
      return result({ action: "borrow", native: true, asset: NATIVE, amount: a.word(1) });
    }
    case SEL.REPAY_ETH: case SEL.REPAY_ETH_MODE: {
      const mode = selector === SEL.REPAY_ETH_MODE;
      const a = new Args(data, mode ? 4 : 3);
      pool(a);
      if (mode) a.variable(2);
      a.mine(mode ? 3 : 2, self);
      if (value === 0n) refuse("nothing sent to repay");
      const amount = a.word(1);
      return result({ action: "repay", native: true, asset: NATIVE, amount, all: amount === MAX_UINT256, sent: value });
    }
  }
  return refuse("unknown function");
}
