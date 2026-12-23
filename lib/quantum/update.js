// Firmware updates over USB (firmware 1.4.0): what the console and the dashboard check in a signed
// firmware file before sending it, and the UPDATE FIRMWARE rows the wallet will show for it, exactly as
// the firmware's src/bvcc_update.c builds them (the host tests compare the two).
//
// A signed file is an ESP-IDF app image (built by BVCC_Quantum_Signer_IDF, padded to 64 KB) followed by
// one 4096-byte signature sector (espsecure sign-data --version 2: RSA-3072, the Secure Boot V2 format).
// The wallet checks it all again: the SHA-256 of what arrives, the image, its signature by a key the
// running firmware trusts, the program and a newer version. Nothing here is trusted by the wallet.

export const UPDATE_CHUNK = 4096; // bytes in one UPDATE_DATA line
export const SECTOR = 4096;
const SIG_BLOCK = 1216;
const ROW_CHARS = 46;
const APP_DESC_MAGIC = 0xabcd5432;
export const CHIPS = Object.freeze({ 0: "ESP32", 9: "ESP32-S3" });

// Keys that sign BVCC firmware: the SHA-256 of each public key (espsecure digest-sbv2-public-key).
export const SIGNING_KEYS = Object.freeze([
  Object.freeze({ digest: "c31cd8fccb9e7d6884c5b594c2bfa390af53411a84e8b7d0aad8dd3bdf9e3e96", name: "BVCC TEST KEY, tests only", test: true }),
  Object.freeze({ digest: "a9b3aab44b26c78cfe7230a821c20566d47fabe2e043b800b3f47dd169071dd4", name: "BVCC KEY 1 (main)", test: false }),
  Object.freeze({ digest: "84bff24928060fd4d2e4a3765c0af85f00e2148236758e587a119e7a8fdda4b0", name: "BVCC KEY 2 (reserve)", test: false }),
  Object.freeze({ digest: "fbce4e9ae140d46ba2af43a2cef01812183bd92943f75aca64a244fa1dfa07d5", name: "BVCC KEY 3 (reserve)", test: false }),
]);

/**
 * The two ESP-IDF builds, told apart by the program name in the image: "secure" (secure boot and flash
 * encryption) and "open" (no eFuses). A board installs only updates of the build it runs.
 */
export const PROGRAMS = Object.freeze({ secure: "BVCC_Quantum_Signer", open: "BVCC_Quantum_Signer_Open" });

/** The program a board runs, from INFO: the open build had the secure one's name before 1.4.7. */
export function boardProgram(secured, version) {
  return secured || compareVersions(version, "1.4.7") < 0 ? PROGRAMS.secure : PROGRAMS.open;
}

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

async function sha256(bytes) {
  return new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
}

/** "MAJOR.MINOR.PATCH" (each 0 to 65535, no leading zeros) as [major, minor, patch], or null. */
export function parseVersion(text) {
  const m = /^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$/.exec(text ?? "");
  if (!m) return null;
  const v = m.slice(1).map(Number);
  return v.every((x) => x <= 65535) ? v : null;
}

/** Negative, 0 or positive as version `a` is older than, the same as or newer than `b` (strings). */
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) throw new Error("Invalid version.");
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

function cString(bytes, offset, length) {
  const field = bytes.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return new TextDecoder().decode(end < 0 ? field : field.subarray(0, end));
}

/**
 * Reads a signed firmware file: { chip, board, project, version, size, sha256, keys } where keys are the
 * digests of the signing keys in its signature sector (hex). Throws if it is not one.
 */
export async function inspectFirmware(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error("Not a file.");
  if (bytes.length < 64 * 1024 + SECTOR || bytes.length % SECTOR) throw new Error("This is not a signed firmware file (size).");
  if (bytes[0] !== 0xe9) throw new Error("This is not an ESP32 firmware image.");
  const chip = bytes[12] | (bytes[13] << 8);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(32, true) !== APP_DESC_MAGIC) throw new Error("This is not an ESP-IDF application image.");
  const version = cString(bytes, 32 + 16, 32);
  const project = cString(bytes, 32 + 48, 32);
  const keys = [];
  const sig = bytes.length - SECTOR;
  for (let i = 0; i < 3; i++) {
    const block = bytes.subarray(sig + i * SIG_BLOCK, sig + (i + 1) * SIG_BLOCK);
    if (block[0] !== 0xe7 || block[1] !== 0x02) break;
    keys.push(hex(await sha256(block.subarray(36, 812))));
  }
  if (!keys.length) throw new Error("The file has no signature: sign it first (espsecure sign-data --version 2).");
  return { chip, board: CHIPS[chip] ?? "unknown chip " + chip, project, version, size: bytes.length, sha256: hex(await sha256(bytes)), keys };
}

/** The name BVCC gives a signing key (hex digest), or null; and whether it is the test key. */
export function signingKey(digest) {
  return SIGNING_KEYS.find((k) => k.digest === digest) ?? null;
}

function row(text, warn = false) {
  return { text: text.slice(0, ROW_CHARS), warn, tone: 0, icons: [] };
}

/**
 * The UPDATE FIRMWARE rows: { version, running } as "x.y.z", size in bytes, sha256 and key (hex digests).
 * As bvcc_update_rows() in the firmware.
 */
export function updateRows({ version, running, size, sha256: digest, key }) {
  const v = parseVersion(version), r = parseVersion(running);
  if (!v || !r || !/^[0-9a-f]{64}$/.test(digest) || !/^[0-9a-f]{64}$/.test(key)) throw new Error("Invalid update review.");
  const vs = v.join("."), rs = r.join(".");
  const named = signingKey(key);
  return [
    row("Install: v" + vs),
    row("Running now: v" + rs),
    row("Size: " + String(size).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + " bytes"),
    row("SHA-256 of the file:"),
    row(digest.slice(0, 32)),
    row(digest.slice(32)),
    named ? row("Signed by: " + named.name, named.test) : row("Signed by: a key BVCC does not list", true),
    row("Key: " + key.slice(0, 16) + "..." + key.slice(48)),
    row("Your PIN next. If the new version does not"),
    row("start, v" + rs + " returns by itself."),
  ];
}

/** Standard base64 of `bytes` (what UPDATE_DATA carries). */
export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
