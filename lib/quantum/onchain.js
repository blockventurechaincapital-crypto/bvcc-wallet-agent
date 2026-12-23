// On-chain flows without DOM access: reading the files written by the
// BVCC_Quantum_Wallet_Account scripts, previewing the exact screens the wallet will
// display, and building the signed files those scripts read back. This page never
// contacts a network.
import {
  ENTRY_POINT_V09, SUPPORTED_CHAINS, ReviewError, UOP_STATUS, accountLogic, accountVersionLabel, bindingDigest, bindingRows, bytesToHex,
  cloneAddress, encodeUserOpSignature, formatPpm, packUopRequest, publicKeyHash, reviewScreens, reviewUserOpRequest,
  toChecksumAddress,
} from "./eth.js";

export const MAX_FILE_BYTES = 64 * 1024;
/** The console refuses to sign a request expiring sooner than this (seconds). */
export const MIN_REMAINING_SECONDS = 60;
/** Requests valid for longer than this get a warning (seconds). */
export const LONG_VALIDITY_SECONDS = 3600;

// The firmware's ERROR codes for each rejection (src/bvcc_eth.h, eth_ui.h uopError).
const STATUS_NAMES = new Map([
  [UOP_STATUS.FORMAT, "REQUEST_FORMAT"], [UOP_STATUS.CHAIN, "UNSUPPORTED_CHAIN"],
  [UOP_STATUS.ENTRY_POINT, "UNSUPPORTED_ENTRY_POINT"], [UOP_STATUS.CALL, "UNSUPPORTED_CALL"],
  [UOP_STATUS.GAS, "UNSUPPORTED_GAS"], [UOP_STATUS.NONCE, "UNSUPPORTED_NONCE"], [UOP_STATUS.EXPIRY, "INVALID_EXPIRY"],
  [UOP_STATUS.IMPLEMENTATION, "UNSUPPORTED_ACCOUNT"],
]);

function reviewFailure(error) {
  if (error instanceof ReviewError) {
    return new Error((STATUS_NAMES.get(error.status) ?? "REQUEST_FORMAT") + ": " + error.message);
  }
  return error;
}

/** "v1.0, protocol fee 0.15%" for pinned account logic. */
export function accountDescription(logic) {
  return accountVersionLabel(logic.version) + ", " + (logic.feePpm === 0n ? "no protocol fee" : "protocol fee " + formatPpm(logic.feePpm));
}
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

function parseJson(text, label) {
  if (typeof text !== "string" || !text.trim()) throw new Error("Paste or load the " + label + ".");
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error("The " + label + " is too large.");
  try {
    const value = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch {
    // reported below
  }
  throw new Error("The " + label + " is not a JSON object.");
}

function requireAddress(value, field) {
  if (typeof value !== "string" || !ADDRESS.test(value)) throw new Error("Missing or invalid " + field + " address.");
  return toChecksumAddress(value);
}

function requireChain(value) {
  const chainId = Number(value);
  if (!SUPPORTED_CHAINS.has(chainId)) throw new Error("Unsupported chain: the wallet signs for Ethereum (1), Arbitrum One (42161), Base (8453), BNB Chain (56), Polygon (137), Arbitrum Sepolia (421614) and Anvil (31337).");
  return chainId;
}

/** evidence/deployment-<chainId>.json written by script/Deploy.s.sol. */
export function parseDeployment(text) {
  const d = parseJson(text, "deployment file");
  const chainId = requireChain(d.chainId);
  if (d.entryPoint !== undefined && String(d.entryPoint).toLowerCase() !== ENTRY_POINT_V09) {
    throw new Error("The deployment uses another EntryPoint.");
  }
  const implementation = requireAddress(d.implementation, "implementation");
  const factory = requireAddress(d.factory, "factory");
  const logic = accountLogic(implementation, chainId, factory);
  if (!logic) throw new Error("UNSUPPORTED_ACCOUNT: the wallet does not know this account logic and factory.");
  return {
    chainId,
    chainName: SUPPORTED_CHAINS.get(chainId),
    factory,
    implementation,
    account: accountDescription(logic),
  };
}

/**
 * What the wallet will show for a binding (its rows, as eth.js bindingRows gives them)
 * and the digest it will sign. `fingerprint` is the SHA-256 of the public key in hex.
 */
export function bindingPreview(deployment, publicKey, fingerprint) {
  const keyHash = publicKeyHash(publicKey);
  const wallet = cloneAddress(deployment.factory, deployment.implementation, keyHash);
  let rows;
  try {
    rows = bindingRows(wallet, deployment.factory, deployment.implementation, fingerprint);
  } catch (error) {
    throw reviewFailure(error);
  }
  return { wallet, publicKeyHash: bytesToHex(keyHash), digest: bindingDigest(wallet, keyHash), rows };
}

/** evidence/wallet-binding.json for script/Wallet.s.sol RegisterKey and CreateWallet. */
export function bindingRecord({ deployment, preview, publicKey, fingerprint, firmware, signature }) {
  return {
    kind: "BVCC-BIND-v1",
    source: "hardware",
    firmware,
    chainId: deployment.chainId,
    publicKey: bytesToHex(publicKey),
    publicKeyHash: preview.publicKeyHash,
    publicKeySha256: "0x" + fingerprint,
    factory: deployment.factory,
    implementation: deployment.implementation,
    wallet: preview.wallet,
    bindingDigest: bytesToHex(preview.digest),
    bindingSignature: bytesToHex(signature),
  };
}

/** evidence/userop-request-<chainId>-<nonce>.json written by PrepareUserOp. */
export function parseUserOpRequest(text) {
  const r = parseJson(text, "UserOperation request");
  if (r.kind !== "BVCC-UOP-v1") throw new Error("Expected a BVCC-UOP-v1 request from PrepareUserOp.");
  requireChain(r.chainId);
  for (const field of ["entryPoint", "factory", "implementation", "sender"]) requireAddress(r[field], field);
  for (const field of ["callData", "accountGasLimits", "gasFees", "userOpHash"]) {
    if (typeof r[field] !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(r[field])) throw new Error("Invalid " + field + ".");
  }
  for (const field of ["nonce", "preVerificationGas", "validUntil"]) {
    if (!/^[0-9]+$/.test(String(r[field]))) throw new Error("Invalid " + field + ".");
  }
  return r;
}

/**
 * Applies the wallet's review rules with its public key, so the console shows the same
 * screens (`screens`, from eth.js reviewScreens) and rejects the same requests. `now` is
 * the computer's clock in seconds: the wallet has no trusted clock, so the console
 * refuses requests that expired or are about to.
 */
export function userOpPreview(request, publicKey, now, { blind = false } = {}) {
  let review;
  try {
    // `blind`: the device's blind-signing setting (INFO BLIND=1).
    review = reviewUserOpRequest(request, publicKey, { blind });
  } catch (error) {
    throw reviewFailure(error);
  }
  const remaining = Number(review.validUntil) - now;
  return {
    review,
    packed: packUopRequest(request),
    expected: { sender: review.sender, userOpHash: bytesToHex(review.userOpHash) },
    screens: reviewScreens(review),
    blocked: remaining < MIN_REMAINING_SECONDS
      ? (remaining <= 0 ? "This request has expired. Prepare a new one." : "This request expires in under a minute. Prepare a new one.")
      : "",
    warning: remaining > LONG_VALIDITY_SECONDS ? "This request stays valid for more than an hour." : "",
  };
}

/** userop-signed-<chainId>-<nonce>.json for CheckRejections and SubmitUserOp. */
export function signedUserOpRecord(request, preview, signature, firmware) {
  return {
    ...request,
    signedBy: "hardware",
    firmware,
    digest: bytesToHex(preview.review.digest),
    signature: bytesToHex(signature),
    userOpSignature: bytesToHex(encodeUserOpSignature(preview.review.validUntil, signature)),
  };
}

export function signedUserOpFileName(request) {
  return "userop-signed-" + Number(request.chainId) + "-" + String(request.nonce) + ".json";
}
