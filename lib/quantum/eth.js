// BVCC Quantum Wallet 1.0 on-chain encodings: the single source shared by this console,
// BVCC_Quantum_Wallet_Account/tools (fixtures, firmware vectors, scripts) and, through those
// vectors, the firmware. Mirrors BVCCQuantumDigests.sol, BVCCQuantumWalletFactory (ERC-1167
// CREATE2), BVCCQuantumAccount (ERC-7739) and EntryPoint v0.9 getUserOpHash.
// The wallet signs no initCode and no paymaster.
import { keccak_256 } from "@noble/hashes/sha3.js";
import { decodeUniversalRouterSwap } from "./router.js";
import { decodePositionCall, formatSqrtPrice, sqrtPriceAtTick, usableTicks } from "./positions.js";
import { AAVE_MARKETS, aaveMarket, aaveRole, decodeAaveCall } from "./aave.js";
import { LISTED_TOKENS } from "./tokens.js";

const ENCODER = new TextEncoder();

export const CONTEXT = ENCODER.encode("BVCC-QW-v1");
export const ENTRY_POINT_V09 = "0x433709009b8330fda32311df1c2afa402ed8d009";
export const PUBLIC_KEY_BYTES = 1952;
export const SIGNATURE_BYTES = 3309;
export const USER_OP_SIGNATURE_BYTES = 0x60 + 3328;
export const EXECUTE_SELECTOR = hexToBytes("0xe9ae5c53");
export const BATCH_MODE = hexToBytes("0x01" + "00".repeat(31));

export function hexToBytes(hex) {
  if (typeof hex !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(hex)) throw new Error("Invalid hex.");
  const bytes = new Uint8Array((hex.length - 2) / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(2 + 2 * i, 4 + 2 * i), 16);
  return bytes;
}

export function bytesToHex(bytes) {
  return "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function keccak256(bytes) {
  return keccak_256(bytes);
}

/** Big-endian 32-byte word of a non-negative integer below 2^256. */
export function word(value) {
  let v = BigInt(value);
  if (v < 0n || v >= 1n << 256n) throw new Error("Word out of range.");
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function address(addr) {
  const bytes = hexToBytes(addr);
  if (bytes.length !== 20) throw new Error("Invalid address.");
  return bytes;
}

function addressWord(addr) {
  return concatBytes(new Uint8Array(12), address(addr));
}

function bytes32(value) {
  const bytes = value instanceof Uint8Array ? value : hexToBytes(value);
  if (bytes.length !== 32) throw new Error("Expected 32 bytes.");
  return bytes;
}

/** EIP-55 checksum of a 20-byte address. */
export function toChecksumAddress(addr) {
  const lower = bytesToHex(address(addr)).slice(2);
  const hash = bytesToHex(keccak256(ENCODER.encode(lower))).slice(2);
  let out = "0x";
  for (let i = 0; i < 40; i++) out += Number.parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

export const BINDING_TYPEHASH = keccak256(
  ENCODER.encode("BVCCQuantumWalletBinding(address wallet,bytes32 publicKeyHash)"),
);
export const USER_OPERATION_TYPEHASH = keccak256(
  ENCODER.encode("BVCCQuantumUserOperation(bytes32 userOpHash,uint48 validUntil)"),
);
export const PACKED_USEROP_TYPEHASH = keccak256(ENCODER.encode(
  "PackedUserOperation(address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,"
    + "uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData)",
));
const EIP712_DOMAIN_TYPEHASH = keccak256(
  ENCODER.encode("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
);

export function publicKeyHash(publicKey) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== PUBLIC_KEY_BYTES) {
    throw new Error("Invalid ML-DSA-65 public key length.");
  }
  return keccak256(publicKey);
}

/** OpenZeppelin Clones.predictDeterministicAddress: CREATE2 of the ERC-1167 init code. */
export function cloneAddress(factory, implementation, salt) {
  const initCode = concatBytes(
    hexToBytes("0x3d602d80600a3d3981f3363d3d373d3d3d363d73"),
    address(implementation),
    hexToBytes("0x5af43d82803e903d91602b57fd5bf3"),
  );
  const hash = keccak256(concatBytes(new Uint8Array([0xff]), address(factory), bytes32(salt), keccak256(initCode)));
  return toChecksumAddress(bytesToHex(hash.slice(12)));
}

export function bindingDigest(wallet, keyHash) {
  return keccak256(concatBytes(BINDING_TYPEHASH, addressWord(wallet), bytes32(keyHash)));
}

export function entryPointDomainSeparator(chainId, entryPoint = ENTRY_POINT_V09) {
  return keccak256(concatBytes(
    EIP712_DOMAIN_TYPEHASH,
    keccak256(ENCODER.encode("ERC4337")),
    keccak256(ENCODER.encode("1")),
    word(chainId),
    addressWord(entryPoint),
  ));
}

/** Packs two values below 2^128 into one word: high ‖ low. */
export function packUints(high, low) {
  const h = BigInt(high);
  const l = BigInt(low);
  if (h >= 1n << 128n || l >= 1n << 128n || h < 0n || l < 0n) throw new Error("Value exceeds 128 bits.");
  return word((h << 128n) | l);
}

/**
 * EntryPoint v0.9 getUserOpHash for an operation without initCode or paymaster.
 * `op` fields: sender, nonce, initCode, callData, accountGasLimits, preVerificationGas,
 * gasFees, paymasterAndData (hex strings or Uint8Array for byte fields).
 */
export function userOpHash(op, chainId, entryPoint = ENTRY_POINT_V09) {
  const initCode = op.initCode instanceof Uint8Array ? op.initCode : hexToBytes(op.initCode ?? "0x");
  const paymasterAndData = op.paymasterAndData instanceof Uint8Array
    ? op.paymasterAndData : hexToBytes(op.paymasterAndData ?? "0x");
  if (initCode.length || paymasterAndData.length) throw new Error("The wallet signs no initCode or paymaster.");
  const callData = op.callData instanceof Uint8Array ? op.callData : hexToBytes(op.callData);
  const structHash = keccak256(concatBytes(
    PACKED_USEROP_TYPEHASH,
    addressWord(op.sender),
    word(op.nonce),
    keccak256(initCode),
    keccak256(callData),
    bytes32(op.accountGasLimits),
    word(op.preVerificationGas),
    bytes32(op.gasFees),
    keccak256(paymasterAndData),
  ));
  return keccak256(concatBytes(new Uint8Array([0x19, 0x01]), entryPointDomainSeparator(chainId, entryPoint), structHash));
}

export function userOperationDigest(opHash, validUntil) {
  const until = BigInt(validUntil);
  if (until <= 0n || until >= 1n << 48n) throw new Error("validUntil must be a non-zero uint48.");
  return keccak256(concatBytes(USER_OPERATION_TYPEHASH, bytes32(opHash), word(until)));
}

/** ERC-7821 execute(bytes32 mode, bytes executionData) with one call in batch mode. */
export function encodeExecuteSingle(target, value, data = new Uint8Array()) {
  const padded = concatBytes(data, new Uint8Array((32 - (data.length % 32)) % 32));
  const executionData = concatBytes(
    word(0x20), word(1), word(0x20),
    addressWord(target), word(value), word(0x60), word(data.length), padded,
  );
  return concatBytes(EXECUTE_SELECTOR, BATCH_MODE, word(0x40), word(executionData.length), executionData);
}

/** ERC-7821 execute(bytes32 mode, bytes executionData) with 1..n calls in batch mode. */
export function encodeExecuteBatch(calls) {
  const tuples = calls.map(({ target, value = 0n, data = new Uint8Array() }) => {
    const bytes = data instanceof Uint8Array ? data : hexToBytes(data);
    const padded = concatBytes(bytes, new Uint8Array((32 - (bytes.length % 32)) % 32));
    return concatBytes(addressWord(target), word(value), word(0x60), word(bytes.length), padded);
  });
  const offsets = [];
  let offset = 32 * calls.length;
  for (const t of tuples) {
    offsets.push(word(offset));
    offset += t.length;
  }
  const executionData = concatBytes(word(0x20), word(calls.length), ...offsets, ...tuples);
  return concatBytes(EXECUTE_SELECTOR, BATCH_MODE, word(0x40), word(executionData.length), executionData);
}

/** userOp.signature = abi.encode(uint48 validUntil, bytes signature). */
export function encodeUserOpSignature(validUntil, signature) {
  if (!(signature instanceof Uint8Array) || signature.length !== SIGNATURE_BYTES) {
    throw new Error("Invalid ML-DSA-65 signature length.");
  }
  return concatBytes(word(validUntil), word(0x40), word(SIGNATURE_BYTES), signature, new Uint8Array(19));
}

// ---------------------------------------------------------------------------
// ERC-1271 / ERC-7739: what the device signs for dApps. Mirrors
// OpenZeppelin ERC7739 and ERC7739Utils v5.6.1, which BVCCQuantumAccount inherits unchanged.
// Only nested hashes bound to the account's EIP-712 domain are accepted on-chain, so the
// device signs one of:
//   PersonalSign   hashTypedData(accountDomain, keccak256(PERSONAL_SIGN_TYPEHASH, eip191Hash))
//   TypedDataSign  hashTypedData(appDomain, keccak256(TypedDataSign typehash, contentsHash,
//                  keccak256(name), keccak256(version), chainId, wallet, salt = 0))
// ---------------------------------------------------------------------------

export const ACCOUNT_EIP712_NAME = "BVCC Quantum Wallet";
export const ACCOUNT_EIP712_VERSION = "1";
export const PERSONAL_SIGN_TYPEHASH = keccak256(ENCODER.encode("PersonalSign(bytes prefixed)"));

/** EIP-191 personal message hash ("\x19Ethereum Signed Message:\n" + decimal length). */
export function eip191Hash(message) {
  if (!(message instanceof Uint8Array)) throw new Error("Expected message bytes.");
  return keccak256(concatBytes(ENCODER.encode("\x19Ethereum Signed Message:\n" + message.length), message));
}

/** EIP-712 domain separator of the fields present, in the standard order (Permit2 has no version). */
export function domainSeparator({ name, version, chainId, verifyingContract, salt }) {
  const fields = [];
  const values = [];
  if (name !== undefined) { fields.push("string name"); values.push(keccak256(ENCODER.encode(name))); }
  if (version !== undefined) { fields.push("string version"); values.push(keccak256(ENCODER.encode(version))); }
  if (chainId !== undefined) { fields.push("uint256 chainId"); values.push(word(chainId)); }
  if (verifyingContract !== undefined) { fields.push("address verifyingContract"); values.push(addressWord(verifyingContract)); }
  if (salt !== undefined) { fields.push("bytes32 salt"); values.push(bytes32(salt)); }
  const typeHash = keccak256(ENCODER.encode("EIP712Domain(" + fields.join(",") + ")"));
  return keccak256(concatBytes(typeHash, ...values));
}

/** The EIP-712 domain separator of an account (its clone address, on one chain). */
export function accountDomainSeparator(chainId, wallet) {
  return domainSeparator({ name: ACCOUNT_EIP712_NAME, version: ACCOUNT_EIP712_VERSION, chainId, verifyingContract: wallet });
}

/** keccak256("\x19\x01" || separator || structHash). */
export function typedDataHash(separator, structHash) {
  return keccak256(concatBytes(new Uint8Array([0x19, 0x01]), bytes32(separator), bytes32(structHash)));
}

/** The 32 bytes the device signs for personal_sign of `message` by `wallet` on `chainId`. */
export function personalSignDigest(chainId, wallet, message) {
  const struct = keccak256(concatBytes(PERSONAL_SIGN_TYPEHASH, eip191Hash(message)));
  return typedDataHash(accountDomainSeparator(chainId, wallet), struct);
}

/**
 * The 32 bytes the device signs for EIP-712 typed data: `appSeparator` is the dApp's domain
 * separator, `contentsHash` the struct hash of the message, `contentsType` its EIP-712 type
 * string starting with `contentsName` (ERC-7739 implicit mode).
 */
export function typedDataSignDigest({ chainId, wallet, appSeparator, contentsName, contentsType, contentsHash }) {
  const typehash = keccak256(ENCODER.encode(
    "TypedDataSign(" + contentsName
      + " contents,string name,string version,uint256 chainId,address verifyingContract,bytes32 salt)" + contentsType,
  ));
  const struct = keccak256(concatBytes(
    typehash, bytes32(contentsHash),
    keccak256(ENCODER.encode(ACCOUNT_EIP712_NAME)), keccak256(ENCODER.encode(ACCOUNT_EIP712_VERSION)),
    word(chainId), addressWord(wallet), new Uint8Array(32),
  ));
  return typedDataHash(appSeparator, struct);
}

/**
 * The contents name ERC-7739's implicit mode reads from an EIP-712 type string (OpenZeppelin
 * ERC7739Utils.decodeContentsDescr): the type ends with ")" and its name runs up to the first "(",
 * not empty and without space, comma or parenthesis. Null where the account would refuse it.
 */
export function contentsNameOf(contentsType) {
  if (typeof contentsType !== "string" || !contentsType.endsWith(")")) return null;
  const end = contentsType.indexOf("(");
  if (end <= 0) return null;
  const name = contentsType.slice(0, end);
  return /[\0 ,()]/.test(name) ? null : name;
}

/** EIP-712 encodeType: the primary type, then the struct types it uses, sorted by name. */
export function encodeEip712Type(primaryType, types) {
  const base = (t) => t.replace(/(\[[0-9]*\])+$/, "");
  const found = new Set();
  const walk = (name) => {
    if (found.has(name) || !types[name]) return;
    found.add(name);
    for (const f of types[name]) walk(base(f.type));
  };
  walk(primaryType);
  found.delete(primaryType);
  const encode = (name) => name + "(" + types[name].map((f) => f.type + " " + f.name).join(",") + ")";
  return [primaryType, ...[...found].sort()].map(encode).join("");
}

/** ERC-7739 typed-data signature: signature || appSeparator || contentsHash || contentsType || uint16 length. */
export function encodeTypedDataSignature(signature, appSeparator, contentsHash, contentsType) {
  const descr = ENCODER.encode(contentsType);
  if (descr.length > 0xffff) throw new Error("Contents type too long.");
  return concatBytes(signature, bytes32(appSeparator), bytes32(contentsHash), descr,
    new Uint8Array([descr.length >> 8, descr.length & 0xff]));
}

// The two permits the device decodes. Any other typed data is refused.
export const PERMIT_2612_TYPE = "Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)";
export const PERMIT2_SINGLE_TYPE = "PermitSingle(PermitDetails details,address spender,uint256 sigDeadline)"
  + "PermitDetails(address token,uint160 amount,uint48 expiration,uint48 nonce)";
const PERMIT2_DETAILS_TYPE = "PermitDetails(address token,uint160 amount,uint48 expiration,uint48 nonce)";
export const PERMIT2_BATCH_TYPE = "PermitBatch(PermitDetails[] details,address spender,uint256 sigDeadline)" + PERMIT2_DETAILS_TYPE;
/** Tokens a Permit2 PermitBatch may carry for the device: app.uniswap.org asks for one or two. */
export const MAX_PERMIT_BATCH = 2;
/** Uniswap Permit2, the same address on every chain. */
export const PERMIT2_ADDRESS = "0x000000000022d473030f116ddee9f6b43ac78ba3";

/** EIP-2612 Permit struct hash. */
export function permit2612Hash({ owner, spender, value, nonce, deadline }) {
  return keccak256(concatBytes(keccak256(ENCODER.encode(PERMIT_2612_TYPE)),
    addressWord(owner), addressWord(spender), word(value), word(nonce), word(deadline)));
}

const permit2DetailsHash = ({ token, amount, expiration, nonce }) => keccak256(concatBytes(
  keccak256(ENCODER.encode(PERMIT2_DETAILS_TYPE)), addressWord(token), word(amount), word(expiration), word(nonce)));

/** Permit2 PermitSingle struct hash. */
export function permit2SingleHash({ token, amount, expiration, nonce, spender, sigDeadline }) {
  const details = permit2DetailsHash({ token, amount, expiration, nonce });
  return keccak256(concatBytes(keccak256(ENCODER.encode(PERMIT2_SINGLE_TYPE)), details, addressWord(spender), word(sigDeadline)));
}

/** Permit2 PermitBatch struct hash: the details array hashes as the keccak of its elements' hashes. */
export function permit2BatchHash({ details, spender, sigDeadline }) {
  const list = keccak256(concatBytes(...details.map(permit2DetailsHash)));
  return keccak256(concatBytes(keccak256(ENCODER.encode(PERMIT2_BATCH_TYPE)), list, addressWord(spender), word(sigDeadline)));
}

// ---------------------------------------------------------------------------
// Device review policy (firmware 1.0). The firmware applies the same rules and
// draws the same rows (callRows, summaryRows, bindingRows, messageScreens,
// typedScreens) before it signs; the console and the dashboard apply them before they
// send a request and show the same rows.
// ---------------------------------------------------------------------------

/** Chains the device signs for: the five mainnets of the dashboard, Arbitrum Sepolia and Anvil. */
export const SUPPORTED_CHAINS = new Map([
  [31337, "Anvil local"], [421614, "Arbitrum Sepolia"],
  [1, "Ethereum"], [42161, "Arbitrum One"], [8453, "Base"], [56, "BNB Chain"], [137, "Polygon"],
]);
/** The native coin of each chain: sends, blind calls, swaps paid with it and network fees. */
export const NATIVE_SYMBOLS = new Map([
  [31337, "ETH"], [421614, "ETH"], [1, "ETH"], [42161, "ETH"], [8453, "ETH"], [56, "BNB"], [137, "POL"],
]);
export const MAX_CALL_DATA_BYTES = 8192; // room for dApp calls
export const MAX_CALLS = 4;
/** Characters per row on the device screen (size-1 font). Longer rows wrap. */
export const DISPLAY_COLUMNS = 46;

// ---------------------------------------------------------------------------
// Contacts (firmware bvcc_contacts.c): addresses the user saved on the device with a name.
// Every address row of a review is followed by "Contact: <name>" when the address is one of
// them; the dashboard reads the device's list (CONTACTS) before it previews a review.
// ---------------------------------------------------------------------------

/**
 * How a screen row is drawn (firmware BVCC_TONE_*), set by the code that builds it, never by text
 * from a request. PLAIN: "Label: value", the label muted and the value white (a row ending in ':' is
 * all muted); CONTACT: the value in the contact colour; SELF: the value in the colour of what reaches
 * this wallet; TEXT: the dApp's own words, all white, never split. `warn` rows are all orange.
 */
export const TONE = Object.freeze({ PLAIN: 0, CONTACT: 1, SELF: 2, TEXT: 3 });

export const CONTACTS_MAX = 32;
export const CONTACT_NAME_MAX = 20;
const CONTACT_NAME = /^[A-Za-z0-9 .\-_'&#+()/]{1,20}$/;

/** A valid contact name: 1 to 20 of A-Z a-z 0-9, space and . - _ ' & # + ( ) /, without a leading,
 *  trailing or double space (no ':', so a name never reads as a screen label). */
export function contactNameOk(name) {
  return typeof name === "string" && CONTACT_NAME.test(name) && !name.startsWith(" ") && !name.endsWith(" ") && !name.includes("  ");
}

let contacts = new Map();

/**
 * The device's contacts, [{ address, name }], as its CONTACTS reply gives them ([] or null for none).
 * @param {{ address: string, name: string }[] | null} list
 */
export function setContacts(list) {
  const next = new Map();
  for (const { address, name } of list ?? []) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address) || !contactNameOk(name) || next.size >= CONTACTS_MAX) throw new Error("Invalid contact list.");
    next.set(address.toLowerCase(), name);
  }
  contacts = next;
}

/** An address row (EIP-55 text), then "Contact: <name>" if it is a saved contact (firmware add_address). */
function addressRows(address, warn = false) {
  const lower = address.toLowerCase();
  const name = contacts.get(lower);
  if (name !== undefined) return [...wrap(address, warn), ...wrap("Contact: " + name, false, TONE.CONTACT)];
  // A contact whose address starts and ends like this one (the 4 hex digits a wallet shows on each
  // side) without being it: an address made to pass for that contact (firmware lookalike()).
  for (const [saved, savedName] of contacts) {
    if (saved.slice(2, 6) === lower.slice(2, 6) && saved.slice(-4) === lower.slice(-4)) {
      return [...wrap(address, warn), ...wrap("NOT " + savedName + ": only looks like it", true)];
    }
  }
  return wrap(address, warn);
}
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_UINT160 = (1n << 160n) - 1n;
const PPM = 1_000_000n;

/**
 * Account logic the device signs for, each with the one factory that deploys its wallets,
 * and its protocol fee in parts per million. Both are pinned (security review 2026-12-09,
 * finding 3): with the logic alone, a host could pick a factory that cannot deploy the wallet
 * the device derives, and a binding would show an address no one can ever create.
 * `testOnly` pairs are accepted on Anvil (chain 31337) only, and never in a binding.
 * `version` is major x 10 + minor: 10 is v1.0.
 */
export const ACCOUNT_LOGIC = Object.freeze([
  // BVCC Quantum Wallet 1.0 (CREATE2: the same addresses on every chain).
  { address: "0x8f33388673ac70561f22981e9b981cf890be6ceb", factory: "0x6c8dc03e110423a7f9e3379c693e8184a076493f", version: 10, feePpm: 1500n,
    feeWallet: "0x3e3eb089169a7315a994947465ce5f5fc3a307d4", testOnly: false },
  // Fixed addresses of the Foundry tests: no contract can be deployed there on a real chain.
  { address: "0x00000000000000000000000000000000b0cc0003", factory: "0x00000000000000000000000000000000b0cc0004", version: 10, feePpm: 1500n,
    feeWallet: "0x3e3eb089169a7315a994947465ce5f5fc3a307d4", testOnly: true },
]);
/** The 1.0 factory and account logic: the device's own wallet. */
export const QUANTUM_FACTORY = "0x6c8dc03e110423a7f9e3379c693e8184a076493f";
export const QUANTUM_LOGIC = "0x8f33388673ac70561f22981e9b981cf890be6ceb";

/** "v1.0" for version 10. */
export function accountVersionLabel(version) {
  return "v" + Math.floor(version / 10) + "." + (version % 10);
}

/**
 * Logos the device draws next to a row (src/bvcc_logos.h, in this order; 0 there is none).
 * A logo comes only from these tables, keyed by chain and contract address, never from
 * text a request carries (an EIP-2612 permit names its own token, for instance).
 */
export const ICONS = Object.freeze([
  "eth", "arbitrum", "base", "bnb", "pol", "usdc", "usdt", "dai", "wbtc", "arb", "link", "uni",
  "aave", "pepe", "wsteth", "weeth", "cbbtc", "usde", "ena", "ldo", "crv", "gmx", "pendle", "cake",
  "morpho", "eurc", "btcb", "cbeth", "reth", "tbtc", "usds", "xaut", "rlusd", "usdg", "pyusd", "ton",
  "usd1", "shib", "cro", "qnt", "okb", "leo", "paxg", "usdd", "ondo", "sky", "wld", "mnt",
  "icp", "gho", "render", "usd0", "atom", "tusd", "nexo", "inj", "zro", "ethfi", "strk", "fdusd",
  "aero", "aerodrome", "ohm", "spx", "fet", "pengu", "gno", "wlfi", "virtual", "bonk", "grt", "floki",
  "crvusd", "jasmy", "ens", "comp", "twt", "mana", "axs", "frxusd", "bat", "sand", "cvx", "fluid",
  "syrup", "glm", "chz", "eigen", "1inch", "zk", "snx", "imx", "rsr", "dola", "zrx", "ath",
  "gala", "ausd", "ufi",
]);
/** Logo of each network's "Network:" row. Anvil (31337) has none: it is not Arbitrum. */
export const NETWORK_ICONS = new Map([[1, "eth"], [42161, "arbitrum"], [8453, "base"], [56, "bnb"], [137, "pol"], [421614, "arbitrum"]]);
/** Logo of each network's native coin. */
export const NATIVE_ICONS = new Map([[1, "eth"], [42161, "eth"], [8453, "eth"], [56, "bnb"], [137, "pol"], [421614, "eth"], [31337, "eth"]]);

const token = (chains, address, symbol, decimals, icon, wrapsNative = false) =>
  Object.freeze({ chains, address, symbol, decimals, icon, wrapsNative });

/**
 * Tokens with a logo, and the only ones a swap may pay with the native coin. Each address, symbol and decimals was
 * checked against the Uniswap default token list and on chain (symbol(), decimals()) on
 * 2026-12-08. Display symbols are ASCII: USD\u20ae0 (USDT0) is shown as USDT0. Chain 31337 is
 * Anvil forked from Arbitrum Sepolia. `wrapsNative`: the token a swap may fund with the
 * chain's native coin, the WETH9() of the chain's SwapRouter02 (checked on chain).
 */
export const PINNED_TOKENS = Object.freeze([
  token([421614, 31337], "0x75faf114eafb1bdbe2f0316df893fd58ce46aa4d", "USDC", 6, "usdc"),
  token([421614, 31337], "0x980b62da83eff3d4576c647993b0c1d7faf17c73", "WETH", 18, "eth", true),
  // Ethereum
  token([1], "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "USDC", 6, "usdc"),
  token([1], "0xdac17f958d2ee523a2206206994597c13d831ec7", "USDT", 6, "usdt"),
  token([1], "0x6b175474e89094c44da98b954eedeac495271d0f", "DAI", 18, "dai"),
  token([1], "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", "WETH", 18, "eth", true),
  token([1], "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", "WBTC", 8, "wbtc"),
  // Arbitrum One
  token([42161], "0xaf88d065e77c8cc2239327c5edb3a432268e5831", "USDC", 6, "usdc"),
  token([42161], "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", "USDT0", 6, "usdt"),
  token([42161], "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", "DAI", 18, "dai"),
  token([42161], "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", "WETH", 18, "eth", true),
  token([42161], "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", "WBTC", 8, "wbtc"),
  token([42161], "0x912ce59144191c1204e64559fe8253a0e49e6548", "ARB", 18, "arb"),
  // Base
  token([8453], "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", "USDC", 6, "usdc"),
  token([8453], "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", "USDT", 6, "usdt"),
  token([8453], "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", "DAI", 18, "dai"),
  token([8453], "0x4200000000000000000000000000000000000006", "WETH", 18, "eth", true),
  // BNB Chain (Binance-Peg stablecoins have 18 decimals)
  token([56], "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", "USDC", 18, "usdc"),
  token([56], "0x55d398326f99059ff775485246999027b3197955", "USDT", 18, "usdt"),
  token([56], "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", "DAI", 18, "dai"),
  token([56], "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c", "WBNB", 18, "bnb", true),
  // Polygon
  token([137], "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", "USDC", 6, "usdc"),
  token([137], "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", "USDT0", 6, "usdt"),
  token([137], "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", "DAI", 18, "dai"),
  token([137], "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619", "WETH", 18, "eth"),
  token([137], "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6", "WBTC", 8, "wbtc"),
  token([137], "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270", "WPOL", 18, "pol", true),
]);
/** Aave's aToken of each network's wrapped native coin, named for the approval withdrawETH needs (aave.js). */
const AAVE_TOKENS = AAVE_MARKETS.map((m) => token([m.chain], m.aToken, m.aTokenSymbol, 18, null));
/** Every token the device names, by chain and address: the pinned ones, Aave's and the list of tokens.js. */
export const KNOWN_TOKENS = Object.freeze([
  ...PINNED_TOKENS,
  ...AAVE_TOKENS,
  ...Object.entries(LISTED_TOKENS).flatMap(([chain, tokens]) =>
    tokens.map(([address, symbol, decimals, icon]) => token([Number(chain)], address, symbol, decimals, icon ?? null))),
]);
const TOKEN_INDEX = new Map(KNOWN_TOKENS.flatMap((t) => t.chains.map((c) => [c + ":" + t.address, t])));

/** Uniswap SwapRouter02 of each chain (the dashboard's; code and WETH9() checked on chain). */
export const KNOWN_ROUTERS = Object.freeze([
  { chains: [421614, 31337], address: "0x101f443b4d1b059569d643917553c771e1b9663e", name: "Uniswap SwapRouter02" },
  { chains: [1, 42161, 137], address: "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45", name: "Uniswap SwapRouter02" },
  { chains: [8453], address: "0x2626664c2603336e57b271c5c0b26f421741e481", name: "Uniswap SwapRouter02" },
  { chains: [56], address: "0xb971ef87ede563556b2ed4b1c0b0019111dd85d2", name: "Uniswap SwapRouter02" },
]);

/**
 * Uniswap's Universal Router 2.1.2, the one app.uniswap.org calls (Uniswap/universal-router
 * deploy-addresses; code and PoolManager checked on chain on 2026-12-15).
 */
export const UNIVERSAL_ROUTERS = new Map([
  [1, "0x23617e59a5925b2a4bf75d73ff6711cd0b29de85"],
  [42161, "0x2d01411773c8c24805306e89a41f7855c3c4fe65"],
  [8453, "0xd6145b2d3f379919e8cdeda7b97e37c4b2ca9c40"],
  [56, "0xdc264714f68d84cf29bc605589405e78bdbe7c9f"],
  [137, "0xdc264714f68d84cf29bc605589405e78bdbe7c9f"],
]);
const UNIVERSAL_ROUTER_NAME = "Uniswap Universal Router";

/**
 * Uniswap's position managers: v4 PositionManager and v3 NonfungiblePositionManager (Uniswap
 * deployments; name, PoolManager, Permit2, WETH9 and factory checked on chain on 2026-12-17).
 */
export const POSITION_MANAGERS = Object.freeze([
  { version: 4, chains: [1], address: "0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e" },
  { version: 4, chains: [42161], address: "0xd88f38f930b7952f2db2432cb002e7abbf3dd869" },
  { version: 4, chains: [8453], address: "0x7c5f5a4bbd8fd63184577525326123b519429bdc" },
  { version: 4, chains: [56], address: "0x7a4a5c919ae2541aed11041a1aeee68f1287f95b" },
  { version: 4, chains: [137], address: "0x1ec2ebf4f37e7363fdfe3551602425af0b3ceef9" },
  { version: 4, chains: [421614], address: "0xac631556d3d4019c95769033b5e719dd77124bac" },
  { version: 3, chains: [1, 42161, 137], address: "0xc36442b4a4522e871399cd717abdd847ab11fe88" },
  { version: 3, chains: [8453], address: "0x03a520b32c04bf3beef7beb72e919cf822ed34f1" },
  { version: 3, chains: [56], address: "0x7b8a01b39d58278b5de7e48c8449c9f4f5170613" },
  { version: 3, chains: [421614], address: "0x6b2937bde17889edcf8fbd8de31c3c2a70bc4d65" },
]);

export function positionManager(chainId, address) {
  return POSITION_MANAGERS.find((m) => m.chains.includes(chainId) && m.address === lower(address)) ?? null;
}

/** v3 tick spacing of each fee tier (the factory's enabled tiers). */
const V3_TICK_SPACINGS = new Map([[100n, 1], [500n, 10], [3000n, 60], [10000n, 200]]);

/** Whether `address` is one of the 32-byte words of `data` after the selector, where the account looks for tokens. */
function hasWord(data, address) {
  const target = BigInt(address);
  for (let at = 4; at + 32 <= data.length; at += 32) if (readWord(data, at) === target) return true;
  return false;
}
const NATIVE_ADDRESS = "0x0000000000000000000000000000000000000000";
/** Who a Uniswap contract is, for the "Spender:" row of an approval or a permit; null if unknown. */
function knownSpender(chainId, address) {
  if (lower(address) === PERMIT2_ADDRESS) return "Uniswap Permit2";
  if (UNIVERSAL_ROUTERS.get(chainId) === lower(address)) return UNIVERSAL_ROUTER_NAME;
  const manager = positionManager(chainId, address);
  if (manager) return manager.version === 4 ? "Uniswap v4 positions" : "Uniswap v3 positions";
  const aave = aaveRole(chainId, address);
  if (aave === "pool") return "Aave V3 Pool";
  if (aave === "gateway") return "Aave " + NATIVE_SYMBOLS.get(chainId) + " gateway";
  return knownRouter(chainId, address)?.name ?? null;
}

const SELECTOR_TRANSFER = "0xa9059cbb";
const SELECTOR_APPROVE = "0x095ea7b3";
const SELECTOR_PERMIT2_APPROVE = "0x87517c45"; // Permit2 approve(address token,address spender,uint160 amount,uint48 expiration)
const SELECTOR_ROUTER_EXECUTE = "0x3593564c"; // Universal Router execute(bytes commands,bytes[] inputs,uint256 deadline)
const SELECTOR_EXACT_INPUT_SINGLE = "0x04e45aaf"; // SwapRouter02 exactInputSingle((7 fields))

/** Rejection codes shared with the firmware (src/bvcc_eth.h, bvcc_uop_status). */
export const UOP_STATUS = Object.freeze({
  OK: 0, FORMAT: 1, CHAIN: 2, ENTRY_POINT: 3, CALL: 4, GAS: 5, NONCE: 6, EXPIRY: 7, IMPLEMENTATION: 8, TYPED: 9,
  BLIND_TYPED: 10, // typed data the device does not decode, while BLIND TYPED DATA is off
});

export class ReviewError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const U64 = 1n << 64n;
const U128 = 1n << 128n;

function readWord(bytes, offset) {
  if (offset + 32 > bytes.length) throw new Error("Truncated ABI word.");
  let v = 0n;
  for (let i = 0; i < 32; i++) v = (v << 8n) | BigInt(bytes[offset + i]);
  return v;
}

function wordAddress(bytes, offset) {
  const v = readWord(bytes, offset);
  if (v >> 160n) throw new Error("Invalid address word.");
  return toChecksumAddress("0x" + v.toString(16).padStart(40, "0"));
}

const lower = (a) => a.toLowerCase();

/** The pinned account logic of the pair (`implementation`, `factory`); `chainId` null for a
 *  binding (no chain), where test pairs are refused. */
export function accountLogic(implementation, chainId, factory) {
  const found = ACCOUNT_LOGIC.find((l) => l.address === lower(implementation) && l.factory === lower(factory ?? ""));
  if (!found || (found.testOnly && chainId !== 31337)) return null;
  return found;
}

export function knownToken(chainId, address) {
  return TOKEN_INDEX.get(chainId + ":" + lower(address)) ?? null;
}

export function knownRouter(chainId, address) {
  return KNOWN_ROUTERS.find((r) => r.chains.includes(chainId) && r.address === lower(address)) ?? null;
}

/** Strict decoder of execute(batch mode, Execution[1..4]) in canonical ABI encoding. */
export function decodeExecuteBatch(callData) {
  const cd = callData instanceof Uint8Array ? callData : hexToBytes(callData);
  if (cd.length > MAX_CALL_DATA_BYTES) throw new Error("callData exceeds the device limit.");
  if (cd.length < 4 + 32 * 10 || bytesToHex(cd.slice(0, 4)) !== bytesToHex(EXECUTE_SELECTOR)) {
    throw new Error("Only ERC-7821 execute(bytes32,bytes) is supported.");
  }
  const body = cd.slice(4);
  if (bytesToHex(body.slice(0, 32)) !== bytesToHex(BATCH_MODE)) throw new Error("Only batch mode 0x01 is supported.");
  if (readWord(body, 32) !== 0x40n) throw new Error("Non-canonical executionData offset.");
  const exec = body.slice(96);
  if (readWord(body, 64) !== BigInt(exec.length) || exec.length % 32) throw new Error("Non-canonical executionData length.");
  if (readWord(exec, 0) !== 0x20n) throw new Error("Non-canonical array offset.");
  const n = readWord(exec, 32);
  if (n < 1n || n > BigInt(MAX_CALLS)) throw new Error("Between 1 and 4 calls are supported.");
  const count = Number(n);
  const calls = [];
  let expected = BigInt(32 * count);
  for (let i = 0; i < count; i++) {
    if (readWord(exec, 64 + 32 * i) !== expected) throw new Error("Non-canonical call offset.");
    const at = 64 + Number(expected);
    const target = wordAddress(exec, at);
    const value = readWord(exec, at + 32);
    if (readWord(exec, at + 64) !== 0x60n) throw new Error("Non-canonical call data offset.");
    const lengthWord = readWord(exec, at + 96);
    if (lengthWord > BigInt(exec.length)) throw new Error("Call data too long.");
    const length = Number(lengthWord);
    const padded = Math.ceil(length / 32) * 32;
    if (at + 128 + padded > exec.length) throw new Error("Truncated call data.");
    const data = exec.slice(at + 128, at + 128 + length);
    if (exec.slice(at + 128 + length, at + 128 + padded).some((b) => b !== 0)) throw new Error("Non-zero padding.");
    calls.push({ target, value, data });
    expected += BigInt(128 + padded);
  }
  if (64 + Number(expected) !== exec.length) throw new Error("Trailing bytes after the last call.");
  return calls;
}

const fee = (amount, feePpm) => (amount * feePpm) / PPM;

/**
 * Classifies one call into the shapes the device can display. Anything else throws, or,
 * with blind signing on, becomes a "blind" call that the device shows undecoded (contract,
 * function selector, ETH sent, data length and keccak256). An empty call never passes.
 */
function classifyCall(call, chainId, feePpm, feeWallet, self, blind = false) {
  if (call.data.length === 0 && call.value === 0n) throw new Error("Empty call.");
  try {
    return classifyKnown(call, chainId, feePpm, feeWallet, self);
  } catch (error) {
    if (!blind) throw error;
    const { target, value, data } = call;
    return {
      kind: "blind", target, value, dataLength: data.length,
      selector: data.length >= 4 ? bytesToHex(data.slice(0, 4)) : null, dataHash: keccak256(data),
    };
  }
}

function classifyKnown(call, chainId, feePpm, feeWallet, self) {
  const { target, value, data } = call;
  if (data.length === 0) {
    const f = fee(value, feePpm);
    return { kind: "native", target, to: target, amount: value, fee: f, net: value - f };
  }
  // A position manager is an ERC-721: its approve/transfer move a position, not a token amount.
  // Every call to one is read as a position call, and those it does not know are refused.
  const manager = positionManager(chainId, target);
  if (manager) {
    const weth = PINNED_TOKENS.find((t) => t.wrapsNative && t.chains.includes(chainId)).address;
    const p = decodePositionCall(data, value, { version: manager.version, self, manager: manager.address, weth });
    // The account charges its fee on the tokens it finds as words of the calldata and that grow.
    const received = p.action === "mint" || p.raw || !p.currencies ? [] : p.unwraps ? p.currencies.filter((t) => t !== weth) : p.currencies;
    const feeTokens = received.filter((t) => t !== NATIVE_ADDRESS && hasWord(data, t));
    return { kind: "position", target, ...p, feeTokens };
  }
  // Every call to Aave's Pool, gateway or wrapped-coin debt token is read as an Aave call, and
  // those it does not know are refused.
  const aave = aaveRole(chainId, target);
  if (aave) {
    const a = decodeAaveCall(data, value, { chainId, role: aave, self });
    // The account charges its fee on the tokens it finds as words of the calldata and that grow.
    const feeTokens = (a.action === "withdraw" || a.action === "borrow") && !a.native && hasWord(data, a.asset) ? [a.asset] : [];
    return { kind: "aave", target, role: aave, ...a, feeTokens };
  }
  const selector = bytesToHex(data.slice(0, 4));
  if (selector === SELECTOR_TRANSFER || selector === SELECTOR_APPROVE) {
    if (data.length !== 68 || value !== 0n) throw new Error("Non-canonical token call.");
    const party = wordAddress(data, 4);
    const amount = readWord(data, 36);
    const token = knownToken(chainId, target);
    if (selector === SELECTOR_APPROVE) return { kind: "approve", target, token, spender: party, amount };
    const f = fee(amount, feePpm);
    if (amount + f > MAX_UINT256) throw new Error("Amount overflows with the fee.");
    return { kind: "transfer", target, token, to: party, amount, fee: f, total: amount + f };
  }
  if (selector === SELECTOR_PERMIT2_APPROVE && lower(target) === PERMIT2_ADDRESS) {
    if (data.length !== 4 + 4 * 32 || value !== 0n) throw new Error("Non-canonical Permit2 approval.");
    const tokenAddress = wordAddress(data, 4);
    const amount = readWord(data, 68);
    const expiration = readWord(data, 100);
    if (amount >> 160n || expiration >> 48n) throw new Error("Non-canonical Permit2 approval.");
    return { kind: "permit2", target, token: knownToken(chainId, tokenAddress), tokenAddress, spender: wordAddress(data, 36), amount, expiration };
  }
  if (selector === SELECTOR_ROUTER_EXECUTE && lower(target) === UNIVERSAL_ROUTERS.get(chainId)) {
    const weth = PINNED_TOKENS.find((t) => t.wrapsNative && t.chains.includes(chainId)).address;
    const s = decodeUniversalRouterSwap(data, value, { self, weth, router: lower(target), feeWallet });
    // The account takes its fee on the tokens it finds as whole words of the calldata.
    let feeApplies = false;
    for (let at = 4; at + 32 <= data.length && !feeApplies; at += 32) {
      feeApplies = s.tokenOut !== NATIVE_ADDRESS && readWord(data, at) === BigInt(s.tokenOut);
    }
    return { kind: "router", target, ...s, sold: knownToken(chainId, s.tokenIn), bought: knownToken(chainId, s.tokenOut),
      feeApplies, minFee: feeApplies ? fee(s.amountOutMin, feePpm) : 0n };
  }
  if (selector === SELECTOR_EXACT_INPUT_SINGLE) {
    const router = knownRouter(chainId, target);
    if (!router) throw new Error("Unknown swap router.");
    if (data.length !== 4 + 7 * 32) throw new Error("Non-canonical swap call.");
    const tokenIn = knownToken(chainId, wordAddress(data, 4));
    const tokenOut = knownToken(chainId, wordAddress(data, 36));
    if (!tokenIn || !tokenOut || tokenIn === tokenOut) throw new Error("Swaps need two different known tokens.");
    const poolFee = readWord(data, 68);
    if (poolFee >= 1n << 24n) throw new Error("Invalid pool fee.");
    const recipient = wordAddress(data, 100);
    const amountIn = readWord(data, 132);
    const amountOutMin = readWord(data, 164);
    if (readWord(data, 196) !== 0n) throw new Error("Swap price limits are not supported.");
    const nativeIn = value !== 0n;
    if (nativeIn && (value !== amountIn || !tokenIn.wrapsNative)) throw new Error("The native coin sent to a swap must equal its wrapped input.");
    return {
      kind: "swap", target, router, tokenIn, tokenOut, poolFee, recipient, amountIn, amountOutMin,
      nativeIn, minFee: fee(amountOutMin, feePpm),
    };
  }
  throw new Error("Unsupported call: only ETH sends, ERC-20 transfer/approve, Uniswap swaps and positions, and Aave.");
}

/**
 * Checks an unsigned BVCC-UOP-v1 request against the device policy and the device's
 * public key, and returns what the device displays and signs. The checks run in the
 * firmware's order, so both report the same rejection for the same request.
 */
export function reviewUserOpRequest(request, publicKey, { blind = false } = {}) {
  if (request.kind !== "BVCC-UOP-v1") throw new ReviewError(UOP_STATUS.FORMAT, "Unknown request kind.");
  const callData = hexToBytes(request.callData);
  if (callData.length > MAX_CALL_DATA_BYTES) {
    throw new ReviewError(UOP_STATUS.FORMAT, "callData exceeds the device limit.");
  }
  const chainId = Number(request.chainId);
  if (!SUPPORTED_CHAINS.has(chainId)) throw new ReviewError(UOP_STATUS.CHAIN, "Unsupported chain.");
  if (request.entryPoint.toLowerCase() !== ENTRY_POINT_V09) {
    throw new ReviewError(UOP_STATUS.ENTRY_POINT, "Only EntryPoint v0.9 is supported.");
  }
  const logic = accountLogic(request.implementation, chainId, request.factory);
  if (!logic) throw new ReviewError(UOP_STATUS.IMPLEMENTATION, "Unknown account logic or factory.");
  const validUntil = BigInt(request.validUntil);
  if (validUntil <= 0n || validUntil >= 1n << 48n) throw new ReviewError(UOP_STATUS.EXPIRY, "Invalid validUntil.");
  const nonce = BigInt(request.nonce);
  if (nonce >= U64) throw new ReviewError(UOP_STATUS.NONCE, "Nonce key 0 only.");
  const limits = readWord(hexToBytes(request.accountGasLimits), 0);
  const preVerificationGas = BigInt(request.preVerificationGas);
  if ((limits >> 128n) >= U64 || (limits % U128) >= U64 || preVerificationGas >= U64) {
    throw new ReviewError(UOP_STATUS.GAS, "Gas values must be below 2^64.");
  }
  const keyHash = publicKeyHash(publicKey);
  const sender = cloneAddress(request.factory, request.implementation, keyHash);
  let calls;
  try {
    calls = decodeExecuteBatch(callData).map((c) => classifyCall(c, chainId, logic.feePpm, logic.feeWallet, lower(sender), blind));
  } catch (error) {
    throw new ReviewError(UOP_STATUS.CALL, error.message);
  }
  // The fee shown is the one the account charges for this recipient.
  for (const c of calls) {
    if (c.kind === "swap") {
      c.toSelf = lower(c.recipient) === lower(sender);
      if (!c.toSelf) c.minFee = 0n;
    }
  }
  if (request.sender && sender.toLowerCase() !== request.sender.toLowerCase()) {
    throw new ReviewError(UOP_STATUS.FORMAT, "Request is not for this device's wallet.");
  }
  const op = {
    sender, nonce, initCode: "0x", callData, accountGasLimits: request.accountGasLimits,
    preVerificationGas, gasFees: request.gasFees, paymasterAndData: "0x",
  };
  const opHash = userOpHash(op, chainId, request.entryPoint);
  if (request.userOpHash && request.userOpHash.toLowerCase() !== bytesToHex(opHash)) {
    throw new ReviewError(UOP_STATUS.FORMAT, "userOpHash in the request does not match its fields.");
  }
  const fees = readWord(hexToBytes(request.gasFees), 0);
  const maxGasCost = ((limits >> 128n) + (limits % U128) + preVerificationGas) * (fees % U128);
  return {
    chainId, chainName: SUPPORTED_CHAINS.get(chainId), sender, nonce, logic, calls, maxGasCost, validUntil,
    userOpHash: opHash, digest: userOperationDigest(opHash, validUntil),
  };
}

// ---------------------------------------------------------------------------
// Screen rows. Each row is at most DISPLAY_COLUMNS characters; longer text wraps
// into further rows. `warn` rows are drawn in the warning colour.
// ---------------------------------------------------------------------------

function wrap(text, warn = false, tone = TONE.PLAIN) {
  const row = (t) => (tone === TONE.PLAIN ? { text: t, warn } : { text: t, warn, tone });
  const rows = [];
  for (let i = 0; i < text.length; i += DISPLAY_COLUMNS) rows.push(row(text.slice(i, i + DISPLAY_COLUMNS)));
  return rows.length ? rows : [row("")];
}

/** A row saying that something reaches this wallet ("Recipient: this wallet"): drawn green. */
const selfRow = (text) => wrap(text, false, TONE.SELF);

/** `wrap`, with up to two logos (ICONS) on the first row; missing logos are skipped. */
function wrapIcons(text, icons) {
  const rows = wrap(text);
  const list = icons.filter(Boolean);
  if (list.length) rows[0].icons = list;
  return rows;
}

/**
 * The device draws 22-pixel logos at the right of the card, over their row and the next.
 * A row keeps its logos only where they cover no text: not in the card's last row slot
 * (they would cross its edge), both rows short enough (43 characters beside one logo, 39
 * beside two) and no logos on the row above or below. Otherwise the row shows no logo.
 */
const ICON_ROW_CHARS = [0, 43, 39];

function fitIcons(rows) {
  return rows.map((row, i) => {
    if (!row.icons) return row;
    const limit = ICON_ROW_CHARS[row.icons.length];
    const above = rows[i - 1], below = rows[i + 1];
    const fits = i <= SCREEN_ROWS - 2 && row.text.length <= limit && !above?.icons
      && (!below || (below.text.length <= limit && !below.icons));
    return fits ? row : { text: row.text, warn: row.warn };
  });
}

/** Percentage of a parts-per-million value: 1500 -> "0.15%", 3000 -> "0.3%". */
export function formatPpm(ppm) {
  return formatUnits(BigInt(ppm), 4) + "%";
}

function tokenAmount(token, amount) {
  return token ? formatUnits(amount, token.decimals) + " " + token.symbol : amount.toString() + " units";
}

function feeRows(review, text) {
  return review.logic.feePpm === 0n ? wrap("Protocol fee: none") : text.flatMap((t) => wrap(t));
}

/** Title and rows of call `index` of a review, as the device shows them. */
export function callRows(review, index) {
  const c = review.calls[index];
  const pct = formatPpm(review.logic.feePpm);
  const coin = NATIVE_SYMBOLS.get(review.chainId);
  const rows = [];
  if (c.kind === "blind") {
    const hash = bytesToHex(c.dataHash).slice(2);
    rows.push(...wrap("NOT DECODED: blind signing is on", true), ...wrap("Contract:"), ...addressRows(c.target));
    rows.push(...wrap("Function: " + (c.selector ?? "none")), ...wrap(coin + " sent: " + formatUnits(c.value) + " " + coin));
    rows.push(...wrap("Data: " + c.dataLength + " bytes, keccak256:"), ...wrap(hash.slice(0, 32)), ...wrap(hash.slice(32)));
    rows.push(...feeRows(review, ["Protocol fee: " + pct + " of tokens received"]));
    return { title: "BLIND CALL", rows };
  }
  if (c.kind === "native") {
    rows.push(...wrap("To:"), ...addressRows(c.to), ...wrapIcons("Amount: " + formatUnits(c.amount) + " " + coin, [NATIVE_ICONS.get(review.chainId)]));
    rows.push(...feeRows(review, [
      "Protocol fee (" + pct + "): " + formatUnits(c.fee) + " " + coin,
      "Recipient gets: " + formatUnits(c.net) + " " + coin,
    ]));
    return { title: "SEND " + coin, rows };
  }
  if (c.kind === "transfer" || c.kind === "approve") {
    const symbol = c.token ? c.token.symbol : "TOKEN";
    rows.push(...(c.token ? wrapIcons("Token: " + c.token.symbol, [c.token.icon]) : wrap("Token: unknown, raw units", true)));
    rows.push(...addressRows(c.target));
    if (c.kind === "transfer") {
      rows.push(...wrap("To:"), ...addressRows(c.to), ...wrap("Amount: " + tokenAmount(c.token, c.amount)));
      rows.push(...feeRows(review, [
        "Protocol fee (" + pct + "): " + tokenAmount(c.token, c.fee),
        "Total debited: " + tokenAmount(c.token, c.total),
      ]));
      return { title: "SEND " + symbol, rows };
    }
    const spender = knownSpender(review.chainId, c.spender);
    rows.push(...wrap(spender ? "Spender: " + spender : "Spender:"), ...addressRows(c.spender));
    if (c.amount === 0n) rows.push(...wrap("Allowance: 0 (revoke)"));
    else if (c.amount === MAX_UINT256) rows.push(...wrap("Allowance: UNLIMITED", true));
    else rows.push(...wrap("Allowance: " + tokenAmount(c.token, c.amount)));
    rows.push(...wrap("Protocol fee: none"));
    return { title: (c.amount === 0n ? "REVOKE " : "APPROVE ") + symbol, rows };
  }
  if (c.kind === "permit2") {
    rows.push(...(c.token ? wrapIcons("Token: " + c.token.symbol, [c.token.icon]) : wrap("Token: unknown, raw units", true)), ...addressRows(c.tokenAddress));
    const spender = knownSpender(review.chainId, c.spender);
    rows.push(...wrap("Via Permit2, to:" + (spender ? " " + spender : "")), ...addressRows(c.spender));
    if (c.amount === 0n) rows.push(...wrap("Allowance: 0 (revoke)"));
    else if (c.amount === MAX_UINT160) rows.push(...wrap("Allowance: UNLIMITED", true));
    else rows.push(...wrap("Allowance: " + tokenAmount(c.token, c.amount)));
    rows.push(...wrap("Until: " + (c.expiration === 0n ? "this block only" : utcOrNever(c.expiration))), ...wrap("Protocol fee: none"));
    return { title: (c.amount === 0n ? "REVOKE " : "APPROVE ") + (c.token ? c.token.symbol : "TOKEN"), rows };
  }
  if (c.kind === "router") {
    const side = (label, address, token, amount, icons) => {
      if (address === NATIVE_ADDRESS) return wrapIcons(label + formatUnits(amount) + " " + coin, icons);
      if (token) return wrapIcons(label + tokenAmount(token, amount), icons);
      return [...wrap(label + tokenAmount(null, amount) + " of unknown token", true), ...addressRows(toChecksumAddress(address), true)];
    };
    // The amount bought on its own row leaves room for the two logos beside "Sell".
    const bought = c.tokenOut === NATIVE_ADDRESS ? wrap(formatUnits(c.amountOutMin) + " " + coin)
      : c.bought ? wrap(tokenAmount(c.bought, c.amountOutMin))
        : [...wrap(tokenAmount(null, c.amountOutMin) + " of unknown token", true), ...addressRows(toChecksumAddress(c.tokenOut), true)];
    const icon = (address, token) => (address === NATIVE_ADDRESS ? NATIVE_ICONS.get(review.chainId) : token?.icon);
    rows.push(...wrap("Router: " + UNIVERSAL_ROUTER_NAME), ...addressRows(c.target));
    rows.push(...side(c.exactOut ? "Sell at most: " : "Sell: ", c.tokenIn, c.sold, c.amountIn, [icon(c.tokenIn, c.sold), icon(c.tokenOut, c.bought)]));
    rows.push(...wrap("Receive at least:", !c.bought && c.tokenOut !== NATIVE_ADDRESS), ...bought);
    if (c.amountOutMin === 0n) rows.push(...wrap("NO MINIMUM: you may receive nothing", true));
    if (c.permit) rows.push(...wrap("With the Permit2 permit you signed"));
    if (c.appFeePpm > c.bvccFeePpm) rows.push(...wrap("App fee: " + formatPpm(c.appFeePpm - c.bvccFeePpm) + ", to another address"));
    rows.push(...selfRow("Recipient: this wallet"));
    if (c.feeApplies) {
      rows.push(...feeRows(review, [
        "Protocol fee: " + pct + " of " + (c.bought ? c.bought.symbol : "the tokens") + " received",
        "(at least " + tokenAmount(c.bought, c.minFee) + ")",
      ]));
    }
    if (c.bvccFeePpm > 0n) {
      // The router pays it to the account's own fee wallet (PAY_PORTION or TAKE_PORTION).
      const paidIn = c.tokenOut === NATIVE_ADDRESS ? coin : c.bought ? c.bought.symbol : "the tokens";
      rows.push(...wrap("BVCC fee: " + formatPpm(c.bvccFeePpm) + (c.bvccFeeOfOut ? " of " + paidIn + " received" : "")));
    } else if (!c.feeApplies) {
      rows.push(...wrap("Protocol fee: none"));
    }
    return { title: "SWAP", rows };
  }
  if (c.kind === "position") return positionRows(review, c, coin, pct);
  if (c.kind === "aave") return aaveRows(review, c, coin, pct);
  rows.push(...wrap("Router: " + c.router.name), ...addressRows(c.target));
  rows.push(...wrapIcons("Sell: " + (c.nativeIn ? formatUnits(c.amountIn) + " " + coin + " (as " + c.tokenIn.symbol + ")" : tokenAmount(c.tokenIn, c.amountIn)),
    [c.nativeIn ? NATIVE_ICONS.get(review.chainId) : c.tokenIn.icon, c.tokenOut.icon]));
  // The amount on its own row leaves room for the two logos beside "Sell" (they span two rows).
  rows.push(...wrap("Receive at least:"), ...wrap(tokenAmount(c.tokenOut, c.amountOutMin)));
  rows.push(...wrap("Pool fee tier: " + formatPpm(c.poolFee)));
  if (c.toSelf) {
    rows.push(...selfRow("Recipient: this wallet"));
    rows.push(...feeRows(review, [
      "Protocol fee: " + pct + " of " + c.tokenOut.symbol + " received",
      "(at least " + tokenAmount(c.tokenOut, c.minFee) + ")",
    ]));
  } else {
    rows.push(...wrap("Recipient: OTHER ADDRESS", true), ...addressRows(c.recipient, true), ...wrap("Protocol fee: none"));
  }
  return { title: "SWAP", rows };
}

/**
 * A Uniswap position call. Deposits show the most each currency can cost, withdrawals the least
 * each pays; a v3 call on an existing position names no currency, so its amounts are raw units.
 */
function positionRows(review, c, coin, pct) {
  const rows = [];
  const native = (a) => a === NATIVE_ADDRESS;
  const tokens = c.currencies ? c.currencies.map((a) => (native(a) ? null : knownToken(review.chainId, a))) : null;
  const symbol = (i) => (native(c.currencies[i]) ? coin : tokens[i] ? tokens[i].symbol : "unknown token");
  const icon = (i) => (native(c.currencies[i]) ? NATIVE_ICONS.get(review.chainId) : tokens[i]?.icon);
  const decimals = (i) => (native(c.currencies[i]) ? 18 : tokens[i]?.decimals);
  const unknown = c.currencies ? [0, 1].filter((i) => !native(c.currencies[i]) && !tokens[i]) : [];
  // One amount per row; an unknown token's amount in raw units, its address in the pool rows.
  const amounts = (list) => list.flatMap((amount, i) => {
    if (!c.currencies) return wrap(tokenAmount(null, amount) + " of token" + i, true);
    if (native(c.currencies[i])) return wrap(formatUnits(amount) + " " + coin);
    return wrap(tokenAmount(tokens[i], amount) + (tokens[i] ? "" : " of unknown token"), !tokens[i]);
  });
  const pair = () => (c.currencies ? symbol(0) + " / " + symbol(1) : "");
  const addresses = () => unknown.flatMap((i) => addressRows(toChecksumAddress(c.currencies[i]), true));
  const sent = () => (c.value > 0n
    ? [...wrap(coin + " sent" + (c.version === 3 ? " as W" + coin : "") + ": " + formatUnits(c.value)), ...wrap("Unused " + coin + " returned")] : []);
  const fees = () => {
    if (!c.feeTokens.length) return wrap("Protocol fee: none");
    const names = c.feeTokens.map((t) => symbol(c.currencies.indexOf(t))).join(" and ");
    return feeRows(review, ["Protocol fee: " + pct + " of " + names + " received"]);
  };
  rows.push(...wrap(c.version === 4 ? "Uniswap v4 positions" : "Uniswap v3 positions"), ...addressRows(c.target));
  if (c.tokenId !== null) rows.push(...wrap("Position: #" + c.tokenId.toString()));
  if (c.action === "mint") {
    const { fee, tickSpacing, hooks } = c.key;
    rows.push(...wrapIcons("Pool: " + pair(), [icon(0), icon(1)]), ...addresses());
    const dynamic = fee === 0x800000n;
    rows.push(...wrap((dynamic ? "Fee: dynamic, set by the hook" : "Fee: " + formatPpm(fee)) + (c.version === 4 ? ", tick spacing " + tickSpacing : "")));
    if (c.version === 4) rows.push(...(native(hooks) ? wrap("Hooks: none") : [...wrap("Hooks: UNREVIEWED CONTRACT", true), ...addressRows(toChecksumAddress(hooks), true)]));
    const known = decimals(0) !== undefined && decimals(1) !== undefined;
    const price = (sqrt) => formatSqrtPrice(sqrt, decimals(0), decimals(1));
    if (c.init !== null) {
      rows.push(...wrap("New pool, starting price:", true));
      rows.push(...(known ? wrap(price(c.init) + " " + symbol(1) + " per " + symbol(0), true) : wrap("sqrtPriceX96 " + c.init.toString(), true)));
    }
    const spacing = c.version === 4 ? tickSpacing : V3_TICK_SPACINGS.get(fee) ?? 1;
    const [minTick, maxTick] = usableTicks(spacing);
    if (c.tickLower <= minTick && c.tickUpper >= maxTick) rows.push(...wrap("Price range: full range"));
    else if (!known) rows.push(...wrap("Price range, ticks:"), ...wrap(c.tickLower + " to " + c.tickUpper));
    else {
      const low = c.tickLower <= minTick ? "0" : price(sqrtPriceAtTick(c.tickLower));
      const high = c.tickUpper >= maxTick ? "infinity" : price(sqrtPriceAtTick(c.tickUpper));
      rows.push(...wrap("Price range, " + symbol(1) + " per " + symbol(0) + ":"), ...wrap(low + " to " + high));
    }
    rows.push(...wrap("Deposit at most:"), ...amounts(c.pay), ...sent());
    if (c.permit) rows.push(...wrap("With the Permit2 permit you signed"));
    if (c.hookDataBytes) rows.push(...wrap("Hook data: " + c.hookDataBytes + " bytes"));
    rows.push(...selfRow("Position NFT to: this wallet"), ...wrap("Protocol fee: none"));
    return { title: "NEW POSITION", rows };
  }
  if (c.action === "increase") {
    rows.push(...(c.currencies ? wrapIcons("Pool: " + pair(), [icon(0), icon(1)]) : []), ...addresses());
    if (!c.currencies) rows.push(...wrap("Tokens not named by the call", true));
    rows.push(...wrap("Deposit at most:"), ...amounts(c.pay), ...sent());
    if (c.permit) rows.push(...wrap("With the Permit2 permit you signed"));
    if (c.hookDataBytes) rows.push(...wrap("Hook data: " + c.hookDataBytes + " bytes"));
    rows.push(...fees());
    return { title: "ADD LIQUIDITY", rows };
  }
  // decrease, collect, burn: what reaches this wallet
  rows.push(...(c.currencies ? wrapIcons("Pool: " + pair(), [icon(0), icon(1)]) : []), ...addresses());
  if (!c.currencies && (c.receive || c.collects)) rows.push(...wrap("Tokens not named by the call", true));
  if (c.liquidity !== null && c.liquidity > 0n) rows.push(...wrap("Liquidity removed: " + c.liquidity.toString()));
  const mins = c.unwraps && !c.receive ? c.sweepMins : c.receive;
  // Collecting fees sets no minimum worth showing: only an amount above zero.
  if (mins && (c.action !== "collect" || mins.some((m) => m > 0n))) rows.push(...wrap("Receive at least:"), ...amounts(mins));
  if (c.unwraps) rows.push(...wrap("W" + coin + " paid as " + coin));
  if (c.version === 4 || c.collects) rows.push(...wrap(c.action === "collect" ? "Collects the position's fees" : "Plus the position's uncollected fees"));
  else if (c.action === "decrease") rows.push(...wrap("Kept in the position until collected"));
  if (c.burns) rows.push(...wrap("Then burns the position NFT"));
  if (c.hookDataBytes) rows.push(...wrap("Hook data: " + c.hookDataBytes + " bytes"));
  if (c.version === 4 || c.collects) rows.push(...selfRow("Recipient: this wallet"));
  rows.push(...fees());
  return { title: c.action === "collect" ? "COLLECT FEES" : c.action === "burn" ? "CLOSE POSITION" : "REMOVE LIQUIDITY", rows };
}

/**
 * An Aave call: what leaves the wallet (supply, repay), what reaches it (withdraw, borrow), a
 * collateral or E-Mode switch, or an allowance to borrow in its name. Always this wallet's own.
 */
function aaveRows(review, c, coin, pct) {
  const rows = [];
  if (c.role === "debt") {
    const who = knownSpender(review.chainId, c.delegatee);
    rows.push(...wrap("Aave debt token: " + aaveMarket(review.chainId).debtSymbol), ...addressRows(c.target));
    rows.push(...wrap("May borrow in your name:" + (who ? " " + who : "")), ...addressRows(toChecksumAddress(c.delegatee), !who));
    if (c.amount === 0n) rows.push(...wrap("Allowance: 0 (revoke)"));
    else if (c.amount === MAX_UINT256) rows.push(...wrap("Allowance: UNLIMITED", true));
    else rows.push(...wrap("Allowance: " + formatUnits(c.amount) + " W" + coin));
    if (c.amount !== 0n) rows.push(...wrap("The debt would be this wallet's", !who));
    rows.push(...wrap("Protocol fee: none"));
    return { title: c.amount === 0n ? "REVOKE BORROWING" : "ALLOW BORROWING", rows };
  }
  const token = c.native || !c.asset ? null : knownToken(review.chainId, c.asset);
  const unknown = !c.native && c.asset !== null && !token;
  const name = c.native ? coin : token ? token.symbol : "unknown token";
  const icon = c.native ? NATIVE_ICONS.get(review.chainId) : token?.icon;
  const address = () => (unknown ? addressRows(toChecksumAddress(c.asset), true) : []);
  // An amount, or everything (withdraw, repay); an unknown token's in raw units, with its address.
  const line = (label, suffix = "") => {
    if (c.all) return unknown ? [...wrap(label + "all of unknown token" + suffix, true), ...address()] : wrapIcons(label + "all your " + name + suffix, [icon]);
    if (unknown) return [...wrap(label + tokenAmount(null, c.amount) + " of unknown token", true), ...address()];
    return wrapIcons(label + (c.native ? formatUnits(c.amount) + " " + coin : tokenAmount(token, c.amount)), [icon]);
  };
  const fees = () => (c.feeTokens.length ? feeRows(review, ["Protocol fee: " + pct + " of " + name + " received"]) : wrap("Protocol fee: none"));
  rows.push(...wrap(c.role === "pool" ? "Aave V3 Pool" : "Aave " + coin + " gateway"), ...addressRows(c.target));
  if (c.action === "supply") {
    rows.push(...line("Supply: "));
    if (c.native) rows.push(...wrap("Supplied as W" + coin));
    rows.push(...selfRow("For: this wallet"));
    if (c.permit) rows.push(...wrap("With the permit you signed"));
    rows.push(...wrap("Protocol fee: none"));
    return { title: "AAVE SUPPLY", rows };
  }
  if (c.action === "withdraw") {
    rows.push(...line("Withdraw: "));
    if (c.native) rows.push(...wrap("Paid as " + coin));
    rows.push(...selfRow("Recipient: this wallet"), ...fees());
    return { title: "AAVE WITHDRAW", rows };
  }
  if (c.action === "borrow") {
    rows.push(...line("Borrow: "));
    if (c.native) rows.push(...wrap("Paid as " + coin));
    rows.push(...wrap("Variable rate"), ...wrap("Owed by: this wallet"), ...selfRow("Recipient: this wallet"), ...fees());
    return { title: "AAVE BORROW", rows };
  }
  if (c.action === "repay") {
    rows.push(...line("Repay: ", c.all ? " debt" : ""));
    if (c.native) rows.push(...wrap(coin + " sent: " + formatUnits(c.sent)), ...wrap("Unused " + coin + " returned"));
    if (c.withATokens) rows.push(...wrap("Paid with your supplied " + name));
    rows.push(...wrap("Variable-rate debt of: this wallet"));
    if (c.permit) rows.push(...wrap("With the permit you signed"));
    rows.push(...wrap("Protocol fee: none"));
    return { title: "AAVE REPAY", rows };
  }
  if (c.action === "collateral") {
    const text = (c.enable ? "Use " : "Stop using ") + name + " as collateral";
    rows.push(...(unknown ? [...wrap(text, true), ...address()] : wrapIcons(text, [icon])));
    rows.push(...selfRow("For: this wallet"), ...wrap("Protocol fee: none"));
    return { title: "AAVE COLLATERAL", rows };
  }
  rows.push(...wrap(c.category === 0 ? "E-Mode: off" : "E-Mode category: " + c.category), ...selfRow("For: this wallet"), ...wrap("Protocol fee: none"));
  return { title: "AAVE E-MODE", rows };
}

/** The last page: network, sender, account, gas, nonce, expiry and userOpHash. */
export function summaryRows(review) {
  const hash = bytesToHex(review.userOpHash).slice(2);
  const account = review.logic.feePpm === 0n
    ? "Account: " + accountVersionLabel(review.logic.version) + ", no protocol fee"
    : "Account: " + accountVersionLabel(review.logic.version) + ", protocol fee " + formatPpm(review.logic.feePpm);
  return [
    ...wrapIcons("Network: " + review.chainName + " (" + review.chainId + ")", [NETWORK_ICONS.get(review.chainId)]),
    ...wrap("From (this device's wallet):"), ...addressRows(review.sender),
    ...[account,
    "Max network fee: " + formatUnits(review.maxGasCost) + " " + NATIVE_SYMBOLS.get(review.chainId),
    "Nonce: " + review.nonce.toString(),
    "Expires: " + formatUtc(review.validUntil),
    "Operation hash:", hash.slice(0, 32), hash.slice(32),
    ].flatMap((t) => wrap(t)),
  ];
}

/** Rows in the review card of the device. */
export const SCREEN_ROWS = 11;

/**
 * Every screen of a review, as the device pages through them (bvcc_eth_screen):
 * each call, then the summary, split into screens of SCREEN_ROWS rows and titled
 * "<n>/<total> <NAME>". The device signs only from the last one.
 */
export function reviewScreens(review) {
  const parts = review.calls.map((_, i) => callRows(review, i));
  parts.push({ title: "SUMMARY", rows: summaryRows(review) });
  return pageParts(parts);
}

/** Splits parts into screens of SCREEN_ROWS rows titled "<n>/<total> <NAME>". */
function pageParts(parts) {
  const screens = [];
  for (const part of parts) {
    for (let i = 0; i < part.rows.length; i += SCREEN_ROWS) {
      screens.push({ title: part.title, rows: fitIcons(part.rows.slice(i, i + SCREEN_ROWS)) });
    }
  }
  return screens.map((s, i) => ({ title: (i + 1) + "/" + screens.length + " " + s.title, rows: s.rows }));
}

/**
 * Plain-text rendering of screens: title line, then rows marked "!" (warning) or " ".
 * With `icons`, a row with logos ends in " @" and their names (firmware test vectors).
 */
export function screensText(screens, { icons = false } = {}) {
  const line = (r) => rowMark(r) + r.text + (icons && r.icons ? " @" + r.icons.join(",") : "") + "\n";
  return screens.map((s) => s.title + "\n" + s.rows.map(line).join("")).join("");
}

/**
 * The SAVE CONTACTS screens (firmware bvcc_eth_contacts_screen): three contacts a screen, each with its
 * name, full address and, when its address is already saved under another name, that name (`replaces`),
 * then the reminder.
 * @param {{ address: string, name: string, replaces?: string | null }[]} entries 1 to CONTACTS_MAX
 */
export function contactsScreens(entries) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > CONTACTS_MAX) throw new Error("1 to 32 contacts.");
  const parts = [];
  for (let i = 0; i < entries.length; i += 3) {
    const rows = [];
    entries.slice(i, i + 3).forEach((e, k) => {
      if (!contactNameOk(e.name) || (e.replaces && !contactNameOk(e.replaces))) throw new Error("Invalid contact name.");
      if (k > 0) rows.push(...wrap(""));
      rows.push(...wrap("Name: " + e.name, false, TONE.CONTACT), ...wrap(toChecksumAddress(e.address)));
      if (e.replaces) rows.push(...wrap("Replaces the name: " + e.replaces, true));
    });
    parts.push({ title: "SAVE CONTACTS", rows });
  }
  parts.push({ title: "SAVE CONTACTS", rows: [
    ...wrap("Check every character against a source", true), ...wrap("you trust, not only this computer.", true),
    ...wrap("Reviews will then show each name"), ...wrap("under its address."),
  ] });
  return pageParts(parts);
}

/** Two characters in front of a row in screensText: '!' for a warning, then ' ', 'c', 's' or 't' for its tone. */
export function rowMark(r) {
  return (r.warn ? "!" : " ") + " cst"[r.tone ?? TONE.PLAIN];
}

/** The binding screen: wallet, factory, account logic and fee, device key fingerprint. */
export function bindingRows(wallet, factory, implementation, fingerprintHex) {
  const logic = accountLogic(implementation, null, factory);
  if (!logic) throw new ReviewError(UOP_STATUS.IMPLEMENTATION, "Unknown account logic or factory.");
  const fp = fingerprintHex.replace(/^0x/, "").toLowerCase();
  return [
    ...wrap("Binds this key. Same address on every chain."),
    ...wrap("Wallet address:"), ...addressRows(toChecksumAddress(wallet)),
    ...wrap("Factory:"), ...addressRows(toChecksumAddress(factory)),
    ...[logic.feePpm === 0n ? "Account: " + accountVersionLabel(logic.version) + ", no protocol fee"
      : "Account: " + accountVersionLabel(logic.version) + ", protocol fee " + formatPpm(logic.feePpm),
    "This device key (SHA-256):", fp.slice(0, 32), fp.slice(32),
    ].flatMap((t) => wrap(t)),
  ];
}

/**
 * The SAVE CONTACT screen (firmware bvcc_eth_contact_rows): the name, the full address, a reminder
 * to check it and, when the address is already saved under another name, that name (`replaces`).
 * @param {string} address
 * @param {string} name
 * @param {string | null} [replaces]
 */
export function contactRows(address, name, replaces = null) {
  if (!contactNameOk(name) || (replaces !== null && !contactNameOk(replaces))) throw new Error("Invalid contact name.");
  return [
    ...wrap("Name: " + name, false, TONE.CONTACT), ...wrap("Address:"), ...wrap(toChecksumAddress(address)),
    ...(replaces !== null ? wrap("Replaces the name: " + replaces, true) : []),
    ...wrap("Check every character against a source", true), ...wrap("you trust, not only this computer.", true),
    ...wrap("Reviews will then show under it:"), ...wrap("Contact: " + name, false, TONE.CONTACT),
  ];
}

function uintBytes(value, length) {
  let v = BigInt(value);
  if (v < 0n || v >= 1n << BigInt(8 * length)) throw new Error("Value does not fit in " + length + " bytes.");
  const out = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/**
 * BVCC-UOP-v1, the binary request the device reviews (big-endian):
 * chainId u64 | entryPoint 20 | factory 20 | implementation 20 | nonce 32 |
 * accountGasLimits 32 | preVerificationGas 32 | gasFees 32 | validUntil u48 |
 * callDataLength u16 | callData. The device derives the sender from its own key.
 */
export function packUopRequest(request) {
  const callData = hexToBytes(request.callData);
  if (callData.length > MAX_CALL_DATA_BYTES) throw new Error("callData exceeds the device limit.");
  return concatBytes(
    uintBytes(request.chainId, 8),
    address(request.entryPoint),
    address(request.factory),
    address(request.implementation),
    uintBytes(request.nonce, 32),
    bytes32(request.accountGasLimits),
    uintBytes(request.preVerificationGas, 32),
    bytes32(request.gasFees),
    uintBytes(request.validUntil, 6),
    uintBytes(callData.length, 2),
    callData,
  );
}

/** Decimal with `decimals` fraction digits and trailing zeros trimmed, as the device shows it. */
export function formatUnits(value, decimals = 18) {
  const v = BigInt(value);
  const scale = 10n ** BigInt(decimals);
  const integer = (v / scale).toString();
  const fraction = (v % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? integer + "." + fraction : integer;
}

/** "YYYY-MM-DD HH:MM:SS UTC", as the device shows a Unix time. */
export function formatUtc(timestamp) {
  const iso = new Date(Number(timestamp) * 1000).toISOString();
  return iso.slice(0, 10) + " " + iso.slice(11, 19) + " UTC";
}

/** Single-call helper for the tools: execute(batch mode, [one call]). */
export function decodeExecuteSingle(callData) {
  const calls = decodeExecuteBatch(callData);
  if (calls.length !== 1) throw new Error("Exactly one call is supported.");
  return calls[0];
}

// ---------------------------------------------------------------------------
// Messages and typed data for dApps (ERC-1271 / ERC-7739). The device
// derives its wallet from its own key, rebuilds the ERC-7739 digest itself and shows
// what it signs: the message text (or hex), or the decoded permit.
// ---------------------------------------------------------------------------

export const MAX_SIGN_MESSAGE_BYTES = 1024;
/** Text longer than this many screen rows is shown in hex instead. */
export const MAX_TEXT_ROWS = 64;
const SIWE_SUFFIX = " wants you to sign in with your Ethereum account:";
const FAR_FUTURE = 1n << 35n; // year 3058: shown as "never"
/** Kinds of BVCC-TYPED-v1 requests. */
export const TYPED_KIND = Object.freeze({ PERMIT2_SINGLE: 1, PERMIT_2612: 2, PERMIT2_BATCH: 3, BLIND: 4 });
/** Kind 4, blind typed data: the longest EIP-712 type string the device takes, and its domain fields. */
export const BLIND_TYPE_MAX_BYTES = 900;
export const DOMAIN_FIELD = Object.freeze({ NAME: 1, VERSION: 2, CHAIN_ID: 4, VERIFYING_CONTRACT: 8, SALT: 16 });

function erc1271Logic(implementation, chainId, factory) {
  return accountLogic(implementation, chainId, factory);
}

/** "YYYY-MM-DD HH:MM:SS UTC", or "never (far future)" from 2^35 on. */
function utcOrNever(value) {
  return BigInt(value) >= FAR_FUTURE ? "never (far future)" : formatUtc(value);
}

/** Printable ASCII and line feeds only. */
function isText(bytes) {
  return bytes.every((b) => b === 0x0a || (b >= 0x20 && b <= 0x7e));
}

/** Sign-In with Ethereum (EIP-4361) fields the device checks, or null. */
export function parseSiwe(text) {
  const lines = text.split("\n");
  if (lines.length < 2 || !lines[0].endsWith(SIWE_SUFFIX)) return null;
  const domain = lines[0].slice(0, -SIWE_SUFFIX.length);
  if (!domain.length || !/^0x[0-9a-fA-F]{40}$/.test(lines[1])) return null;
  let chainId = null;
  for (const line of lines) {
    if (line.startsWith("Chain ID: ")) {
      const v = line.slice(10);
      chainId = /^[0-9]{1,15}$/.test(v) ? Number(v) : -1;
      break;
    }
  }
  return { domain, address: lines[1], chainId };
}

/**
 * BVCC-MSG-v1 (big-endian): chainId u64 | factory 20 | implementation 20 |
 * messageLength u16 | message (1 to 1,024 bytes).
 */
export function packMessageRequest(request) {
  const message = hexToBytes(request.message);
  if (message.length < 1 || message.length > MAX_SIGN_MESSAGE_BYTES) throw new Error("Message length out of range.");
  return concatBytes(uintBytes(request.chainId, 8), address(request.factory), address(request.implementation),
    uintBytes(message.length, 2), message);
}

/** Checks a personal_sign request against the device policy; returns what the device shows and signs. */
export function reviewMessageRequest(request, publicKey) {
  if (request.kind !== "BVCC-MSG-v1") throw new ReviewError(UOP_STATUS.FORMAT, "Unknown request kind.");
  const message = hexToBytes(request.message);
  if (message.length < 1 || message.length > MAX_SIGN_MESSAGE_BYTES) {
    throw new ReviewError(UOP_STATUS.FORMAT, "Messages of 1 to 1,024 bytes only.");
  }
  const chainId = Number(request.chainId);
  if (!SUPPORTED_CHAINS.has(chainId)) throw new ReviewError(UOP_STATUS.CHAIN, "Unsupported chain.");
  const logic = erc1271Logic(request.implementation, chainId, request.factory);
  if (!logic) throw new ReviewError(UOP_STATUS.IMPLEMENTATION, "Unknown account logic or factory.");
  const wallet = cloneAddress(request.factory, request.implementation, publicKeyHash(publicKey));
  let mode = "hex";
  let siwe = null;
  if (isText(message)) {
    const text = new TextDecoder().decode(message);
    if (textRows(text).length <= MAX_TEXT_ROWS) {
      siwe = parseSiwe(text);
      mode = siwe ? "siwe" : "text";
    } else {
      mode = "long";
    }
  }
  return {
    chainId, chainName: SUPPORTED_CHAINS.get(chainId), wallet, logic, message, mode, siwe,
    eip191: eip191Hash(message), digest: personalSignDigest(chainId, wallet, message),
  };
}

function textRows(text) {
  return text.split("\n").flatMap((line) => wrap(line, false, TONE.TEXT)); // the dApp's own words
}

/** The message part (title and rows), as the device shows it. */
export function messageRows(review) {
  const len = review.message.length;
  if (review.mode === "hex" || review.mode === "long") {
    const label = review.mode === "hex" ? "Not plain text, shown in hex:" : "Too many lines, shown in hex:";
    return { title: "MESSAGE", rows: [...wrap(label, true), ...wrap(bytesToHex(review.message).slice(2))] };
  }
  const text = new TextDecoder().decode(review.message);
  if (review.mode === "text") return { title: "MESSAGE", rows: [...wrap("Message (" + len + " bytes):"), ...textRows(text)] };
  const s = review.siwe;
  const rows = [...wrap("Website: " + s.domain)];
  if (s.address.toLowerCase() === review.wallet.toLowerCase()) rows.push(...wrap("Account: this wallet"));
  else rows.push(...wrap("Account: NOT THIS WALLET", true), ...wrap(s.address, true));
  if (s.chainId !== null && s.chainId !== review.chainId) {
    rows.push(...wrap("Chain ID in message: " + (s.chainId < 0 ? "invalid" : s.chainId), true));
  }
  rows.push(...wrap("Message:"), ...textRows(text));
  return { title: "SIGN-IN", rows };
}

function signingSummary(review, hashLabel, hash) {
  const h = bytesToHex(hash).slice(2);
  return [
    ...wrapIcons("Network: " + review.chainName + " (" + review.chainId + ")", [NETWORK_ICONS.get(review.chainId)]),
    ...wrap("Signing as (this device's wallet):"), ...addressRows(review.wallet),
    ...["Account: " + accountVersionLabel(review.logic.version) + ", ERC-1271 signatures",
      hashLabel, h.slice(0, 32), h.slice(32),
    ].flatMap((t) => wrap(t)),
  ];
}

/** Every screen of a message review: the message, then a summary. */
export function messageScreens(review) {
  return pageParts([messageRows(review), { title: "SUMMARY", rows: signingSummary(review, "Message hash (EIP-191):", review.eip191) }]);
}

/**
 * BVCC-TYPED-v1 (big-endian): kind u8 | chainId u64 | factory 20 | implementation 20 | body.
 *   kind 1, Permit2 PermitSingle: token 20 | amount u160 | expiration u48 | nonce u48 |
 *     spender 20 | sigDeadline u256   (domain: Permit2 at its canonical address)
 *   kind 2, EIP-2612 Permit: token 20 | nameLength u8 | name | versionLength u8 | version |
 *     spender 20 | value u256 | nonce u256 | deadline u256   (owner: the device's wallet)
 *   kind 3, Permit2 PermitBatch: count u8 (1 to MAX_PERMIT_BATCH) | count x (token 20 | amount u160 |
 *     expiration u48 | nonce u48) | spender 20 | sigDeadline u256   (domain: Permit2)
 *   kind 4, any other EIP-712 data, signed blind (only with BLIND TYPED DATA on): fields u8 (DOMAIN_FIELD
 *     bits) | [nameLength u8 | name] | [versionLength u8 | version] | [chainId u256] |
 *     [verifyingContract 20] | [salt 32] | typeLength u16 | contentsType | contentsHash 32
 */
export function packTypedRequest(request) {
  const head = concatBytes(uintBytes(request.typedKind, 1), uintBytes(request.chainId, 8),
    address(request.factory), address(request.implementation));
  if (request.typedKind === TYPED_KIND.PERMIT2_SINGLE) {
    return concatBytes(head, address(request.token), uintBytes(request.amount, 20), uintBytes(request.expiration, 6),
      uintBytes(request.nonce, 6), address(request.spender), uintBytes(request.sigDeadline, 32));
  }
  if (request.typedKind === TYPED_KIND.BLIND) {
    const d = request.domain;
    const parts = [uintBytes(domainFields(d), 1)];
    for (const label of [d.name, d.version]) {
      if (label === undefined) continue;
      const bytes = ENCODER.encode(label);
      parts.push(uintBytes(bytes.length, 1), bytes);
    }
    if (d.chainId !== undefined) parts.push(uintBytes(d.chainId, 32));
    if (d.verifyingContract !== undefined) parts.push(address(d.verifyingContract));
    if (d.salt !== undefined) parts.push(bytes32(d.salt));
    const type = ENCODER.encode(request.contentsType);
    return concatBytes(head, ...parts, uintBytes(type.length, 2), type, bytes32(request.contentsHash));
  }
  if (request.typedKind === TYPED_KIND.PERMIT2_BATCH) {
    return concatBytes(head, uintBytes(request.details.length, 1),
      ...request.details.flatMap((d) => [address(d.token), uintBytes(d.amount, 20), uintBytes(d.expiration, 6), uintBytes(d.nonce, 6)]),
      address(request.spender), uintBytes(request.sigDeadline, 32));
  }
  const name = ENCODER.encode(request.name);
  const version = ENCODER.encode(request.version);
  return concatBytes(head, address(request.token), uintBytes(name.length, 1), name, uintBytes(version.length, 1), version,
    address(request.spender), uintBytes(request.value, 32), uintBytes(request.nonce, 32), uintBytes(request.deadline, 32));
}

/** DOMAIN_FIELD bits of the fields a domain has. */
function domainFields(d) {
  return (d.name !== undefined ? DOMAIN_FIELD.NAME : 0) | (d.version !== undefined ? DOMAIN_FIELD.VERSION : 0)
    | (d.chainId !== undefined ? DOMAIN_FIELD.CHAIN_ID : 0) | (d.verifyingContract !== undefined ? DOMAIN_FIELD.VERIFYING_CONTRACT : 0)
    | (d.salt !== undefined ? DOMAIN_FIELD.SALT : 0);
}

function validLabel(text) {
  const bytes = ENCODER.encode(text);
  return bytes.length >= 1 && bytes.length <= 40 && bytes.every((b) => b >= 0x20 && b <= 0x7e);
}

/**
 * Checks a typed-data request against the device policy; returns what the device shows and signs.
 * `blindTyped`: the device's BLIND TYPED DATA setting, which kind 4 needs.
 */
export function reviewTypedRequest(request, publicKey, { blindTyped = false } = {}) {
  if (request.kind !== "BVCC-TYPED-v1") throw new ReviewError(UOP_STATUS.FORMAT, "Unknown request kind.");
  const kind = Number(request.typedKind);
  if (kind === TYPED_KIND.BLIND) return reviewBlindTyped(request, publicKey, blindTyped);
  if (kind !== TYPED_KIND.PERMIT2_SINGLE && kind !== TYPED_KIND.PERMIT_2612 && kind !== TYPED_KIND.PERMIT2_BATCH) {
    throw new ReviewError(UOP_STATUS.TYPED, "Only Permit2 PermitSingle and PermitBatch and EIP-2612 Permit are supported.");
  }
  if (kind === TYPED_KIND.PERMIT2_BATCH) {
    const n = request.details?.length ?? 0;
    const fits = (v, bits) => BigInt(v) >= 0n && BigInt(v) < 1n << BigInt(bits);
    if (n < 1 || n > MAX_PERMIT_BATCH || !request.details.every((d) => fits(d.amount, 160) && fits(d.expiration, 48) && fits(d.nonce, 48))) {
      throw new ReviewError(UOP_STATUS.FORMAT, "A PermitBatch of 1 to " + MAX_PERMIT_BATCH + " tokens.");
    }
  }
  if (kind === TYPED_KIND.PERMIT_2612 && (!validLabel(request.name) || !validLabel(request.version))) {
    throw new ReviewError(UOP_STATUS.FORMAT, "Token name and version: 1 to 40 printable ASCII characters.");
  }
  const chainId = Number(request.chainId);
  if (!SUPPORTED_CHAINS.has(chainId)) throw new ReviewError(UOP_STATUS.CHAIN, "Unsupported chain.");
  const logic = erc1271Logic(request.implementation, chainId, request.factory);
  if (!logic) throw new ReviewError(UOP_STATUS.IMPLEMENTATION, "Unknown account logic or factory.");
  const wallet = cloneAddress(request.factory, request.implementation, publicKeyHash(publicKey));
  const token = kind === TYPED_KIND.PERMIT2_BATCH ? null : toChecksumAddress(request.token);
  const spender = toChecksumAddress(request.spender);
  let appSeparator;
  let contentsHash;
  let contentsName;
  let contentsType;
  let fields;
  if (kind === TYPED_KIND.PERMIT2_BATCH) {
    fields = {
      details: request.details.map((d) => ({ token: toChecksumAddress(d.token), amount: BigInt(d.amount), expiration: BigInt(d.expiration), nonce: BigInt(d.nonce) })),
      sigDeadline: BigInt(request.sigDeadline),
    };
    appSeparator = domainSeparator({ name: "Permit2", chainId, verifyingContract: PERMIT2_ADDRESS });
    contentsHash = permit2BatchHash({ spender, ...fields });
    contentsName = "PermitBatch";
    contentsType = PERMIT2_BATCH_TYPE;
  } else if (kind === TYPED_KIND.PERMIT2_SINGLE) {
    fields = { amount: BigInt(request.amount), expiration: BigInt(request.expiration), nonce: BigInt(request.nonce),
      sigDeadline: BigInt(request.sigDeadline) };
    appSeparator = domainSeparator({ name: "Permit2", chainId, verifyingContract: PERMIT2_ADDRESS });
    contentsHash = permit2SingleHash({ token, spender, ...fields });
    contentsName = "PermitSingle";
    contentsType = PERMIT2_SINGLE_TYPE;
  } else {
    fields = { name: request.name, version: request.version, value: BigInt(request.value), nonce: BigInt(request.nonce),
      deadline: BigInt(request.deadline) };
    appSeparator = domainSeparator({ name: request.name, version: request.version, chainId, verifyingContract: token });
    contentsHash = permit2612Hash({ owner: wallet, spender, value: fields.value, nonce: fields.nonce, deadline: fields.deadline });
    contentsName = "Permit";
    contentsType = PERMIT_2612_TYPE;
  }
  return {
    typedKind: kind, chainId, chainName: SUPPORTED_CHAINS.get(chainId), wallet, logic, token, spender, ...fields,
    appSeparator, contentsHash, contentsType, appHash: typedDataHash(appSeparator, contentsHash),
    digest: typedDataSignDigest({ chainId, wallet, appSeparator, contentsName, contentsType, contentsHash }),
  };
}

/**
 * Kind 4: EIP-712 data the device does not decode. It computes the dApp's domain separator from the
 * fields it shows, so the app, contract and network on the screen are the ones signed for; only the
 * message is blind (its struct hash).
 */
function reviewBlindTyped(request, publicKey, blindTyped) {
  if (!blindTyped) throw new ReviewError(UOP_STATUS.BLIND_TYPED, "BLIND TYPED DATA is off on the device.");
  const d = request.domain ?? {};
  const contentsType = request.contentsType;
  const contentsName = contentsNameOf(contentsType);
  const typeBytes = typeof contentsType === "string" ? ENCODER.encode(contentsType) : new Uint8Array();
  const fits = (v, bits) => BigInt(v) >= 0n && BigInt(v) < 1n << BigInt(bits);
  if ((d.name !== undefined && !validLabel(d.name)) || (d.version !== undefined && !validLabel(d.version))
    || (d.chainId !== undefined && !fits(d.chainId, 256))
    || typeBytes.length < 1 || typeBytes.length > BLIND_TYPE_MAX_BYTES || !typeBytes.every((b) => b >= 0x20 && b <= 0x7e)
    || contentsName === null || ENCODER.encode(contentsName).length > 40) {
    throw new ReviewError(UOP_STATUS.FORMAT, "Domain labels: 1 to 40 printable characters; type: 1 to " + BLIND_TYPE_MAX_BYTES
      + " printable characters an ERC-7739 account accepts, its name up to 40.");
  }
  const chainId = Number(request.chainId);
  if (!SUPPORTED_CHAINS.has(chainId)) throw new ReviewError(UOP_STATUS.CHAIN, "Unsupported chain.");
  const logic = erc1271Logic(request.implementation, chainId, request.factory);
  if (!logic) throw new ReviewError(UOP_STATUS.IMPLEMENTATION, "Unknown account logic or factory.");
  const wallet = cloneAddress(request.factory, request.implementation, publicKeyHash(publicKey));
  const domain = {
    ...(d.name !== undefined ? { name: d.name } : {}), ...(d.version !== undefined ? { version: d.version } : {}),
    ...(d.chainId !== undefined ? { chainId: BigInt(d.chainId) } : {}),
    ...(d.verifyingContract !== undefined ? { verifyingContract: toChecksumAddress(d.verifyingContract) } : {}),
    ...(d.salt !== undefined ? { salt: bytesToHex(bytes32(d.salt)) } : {}),
  };
  const appSeparator = domainSeparator(domain);
  const contentsHash = bytes32(request.contentsHash);
  return {
    typedKind: TYPED_KIND.BLIND, chainId, chainName: SUPPORTED_CHAINS.get(chainId), wallet, logic, domain, contentsName,
    appSeparator, contentsHash, contentsType, appHash: typedDataHash(appSeparator, contentsHash),
    digest: typedDataSignDigest({ chainId, wallet, appSeparator, contentsName, contentsType, contentsHash }),
  };
}

/** The permit part (title and rows), as the device shows it. */
export function typedRows(review) {
  if (review.typedKind === TYPED_KIND.BLIND) {
    const d = review.domain;
    const halves = (bytes) => { const h = bytesToHex(bytes).slice(2); return [...wrap(h.slice(0, 32)), ...wrap(h.slice(32))]; };
    const rows = [...wrap("NOT DECODED: blind typed data is on", true)];
    rows.push(...(d.name !== undefined ? wrap("App: " + d.name) : wrap("App: no name", true)));
    if (d.version !== undefined) rows.push(...wrap("Version: " + d.version));
    if (d.verifyingContract !== undefined) rows.push(...wrap("Contract:"), ...addressRows(d.verifyingContract));
    if (d.chainId !== undefined) {
      const same = d.chainId === BigInt(review.chainId);
      rows.push(...wrap("Domain network: " + d.chainId.toString() + (same ? "" : " (NOT this network)"), !same));
    }
    if (d.salt !== undefined) rows.push(...wrap("Salt:"), ...halves(hexToBytes(d.salt)));
    rows.push(...wrap("Type: " + review.contentsName), ...wrap("Data hash (keccak256):"), ...halves(review.contentsHash));
    return { title: "BLIND TYPED DATA", rows };
  }
  const spender = knownSpender(review.chainId, review.spender);
  const rows = [];
  const spenderRows = [...wrap(spender ? "Spender: " + spender : "Spender:"), ...addressRows(review.spender)];
  if (review.typedKind === TYPED_KIND.PERMIT2_BATCH) {
    rows.push(...spenderRows);
    for (const d of review.details) {
      const t = knownToken(review.chainId, d.token);
      rows.push(...(t ? wrapIcons("Token: " + t.symbol, [t.icon]) : wrap("Token: unknown, raw units", true)), ...addressRows(d.token));
      rows.push(...(d.amount === MAX_UINT160 ? wrap("Amount: UNLIMITED", true) : wrap("Amount: " + tokenAmount(t, d.amount))));
      rows.push(...wrap("Allowance expires: " + utcOrNever(d.expiration)), ...wrap("Nonce: " + d.nonce.toString()));
    }
    rows.push(...wrap("Signature valid until: " + utcOrNever(review.sigDeadline)));
    return { title: "PERMIT2", rows };
  }
  const t = knownToken(review.chainId, review.token);
  if (review.typedKind === TYPED_KIND.PERMIT2_SINGLE) {
    rows.push(...(t ? wrapIcons("Token: " + t.symbol, [t.icon]) : wrap("Token: unknown, raw units", true)), ...addressRows(review.token), ...spenderRows);
    rows.push(...(review.amount === MAX_UINT160 ? wrap("Amount: UNLIMITED", true) : wrap("Amount: " + tokenAmount(t, review.amount))));
    rows.push(...wrap("Allowance expires: " + utcOrNever(review.expiration)));
    rows.push(...wrap("Signature valid until: " + utcOrNever(review.sigDeadline)));
    rows.push(...wrap("Nonce: " + review.nonce.toString()));
    return { title: "PERMIT2", rows };
  }
  rows.push(...wrapIcons("Token: " + review.name + (t ? " (" + t.symbol + ")" : ""), [t?.icon]), ...addressRows(review.token), ...spenderRows);
  rows.push(...(review.value === MAX_UINT256 ? wrap("Amount: UNLIMITED", true) : wrap("Amount: " + tokenAmount(t, review.value))));
  rows.push(...wrap("Deadline: " + utcOrNever(review.deadline)));
  rows.push(...wrap("Nonce: " + review.nonce.toString()));
  return { title: "TOKEN PERMIT", rows };
}

/** Every screen of a permit review: the permit, then a summary. */
export function typedScreens(review) {
  return pageParts([typedRows(review), { title: "SUMMARY", rows: signingSummary(review, "Typed data hash:", review.appHash) }]);
}
