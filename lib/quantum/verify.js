import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  PUBLIC_KEY_BYTES, SIGNATURE_BYTES, messageError, signatureContext, toHex,
} from "./protocol.js";
import { CONTEXT } from "./eth.js";

export async function publicKeyFingerprint(publicKey) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== PUBLIC_KEY_BYTES) {
    throw new Error("Invalid ML-DSA-65 public key length.");
  }
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", publicKey)));
}

export function verifyWalletSignature(publicKey, message, signature, requestId) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== PUBLIC_KEY_BYTES
    || !(signature instanceof Uint8Array) || signature.length !== SIGNATURE_BYTES
    || messageError(message)) {
    return false;
  }
  return ml_dsa65.verify(signature, new TextEncoder().encode(message), publicKey, {
    context: signatureContext(requestId),
  });
}

/**
 * Verifies an on-chain signature: ML-DSA-65 over a 32-byte digest (wallet binding
 * or UserOperation) with the FIPS 204 context "BVCC-QW-v1".
 */
export function verifyOnchainSignature(publicKey, digest, signature) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== PUBLIC_KEY_BYTES
    || !(digest instanceof Uint8Array) || digest.length !== 32
    || !(signature instanceof Uint8Array) || signature.length !== SIGNATURE_BYTES) {
    return false;
  }
  return ml_dsa65.verify(signature, digest, publicKey, { context: CONTEXT });
}
