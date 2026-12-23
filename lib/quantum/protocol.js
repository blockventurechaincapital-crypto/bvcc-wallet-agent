export const WIRE_PREFIX = "BVCC/1 ";
export const FIRMWARE_VERSION = "1.4.0";

/** Whether the console and the dashboard sign with firmware `version`: the same major and minor version as
 *  FIRMWARE_VERSION (1.4.x), since a patch release keeps the USB protocol. An older one is updated first. */
export function firmwareCompatible(version) {
  const m = /^([0-9]+)\.([0-9]+)\.([0-9]+)$/.exec(version ?? "");
  const [major, minor] = FIRMWARE_VERSION.split(".");
  return m !== null && m[1] === major && m[2] === minor;
}
export const MAX_MESSAGE_BYTES = 44;
export const PUBLIC_KEY_BYTES = 1952;
export const SIGNATURE_BYTES = 3309;
export const REQUEST_ID_BYTES = 16;
export const SIGN_CONTEXT_PREFIX = "BVCC-USB-v1:";

export const MAX_UOP_REQUEST_BYTES = 204 + 8192; // BVCC-UOP-v1 header + callData limit
export const MAX_MSG_REQUEST_BYTES = 50 + 1024;  // BVCC-MSG-v1 header + message limit
export const MAX_TYPED_REQUEST_BYTES = 1152;     // the longest BVCC-TYPED-v1 request (blind typed data, kind 4)

const TAG_BYTES = WIRE_PREFIX.length + REQUEST_ID_BYTES * 2 + 1;
// Longest reply: SIGNED_TYPED <wallet> <digest> <signature>.
const MAX_RESPONSE_BYTES = TAG_BYTES + "SIGNED_TYPED ".length + 40 + 1 + 64 + 1 + SIGNATURE_BYTES * 2;
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();
const LOWER_HEX = /[^0-9a-f]/;
// Index = the firmware's Screen enum, which the legacy INFO line reports. 0.9.0 appended the
// menu views (address, words, erase confirmation, PIN check), the erased screen, the
// settings, security and info views, and the lock screen (screensaver, PIN required);
// 0.10.0 the blind-signing confirmation; 1.3.2 the blind-typed-data confirmation; 1.3.3 the
// contact list and a contact; 1.4.0 receiving a firmware update.
const LEGACY_STATES = [
  "STARTING", "READY", "PENDING", "RESULT", "LOCKED", "FAILED",
  "SETUP", "SETUP", "SETUP", "SETUP", "SETUP", "SETUP", "SETUP", "SETUP",
  "PIN_SETUP", "PIN_SETUP", "PIN_REQUIRED",
  "MENU", "MENU", "MENU", "MENU", "SETUP",
  "MENU", "MENU", "MENU", "PIN_REQUIRED",
  "MENU", "MENU", "MENU", "MENU",
  "UPDATING",
];
const DEVICE_STATES = new Set([...LEGACY_STATES, "PIN_EXHAUSTED"]);

export function messageError(message) {
  if (typeof message !== "string" || !message.length || message.length > MAX_MESSAGE_BYTES) {
    return "Enter 1 to 44 printable ASCII bytes.";
  }
  if (/[^\x20-\x7e]/.test(message)) return "Use printable ASCII on one line.";
  if (message.startsWith(" ") || message.endsWith(" ") || message.includes("  ")) {
    return "Use single spaces between characters, with no spaces at either end.";
  }
  return "";
}

export function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function decodeHex(hex, length) {
  if (typeof hex !== "string" || hex.length !== length * 2 || LOWER_HEX.test(hex)) {
    throw new Error("Invalid hex length or character.");
  }
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return bytes;
}

export function makeRequestId() {
  return toHex(crypto.getRandomValues(new Uint8Array(REQUEST_ID_BYTES)));
}

export function signatureContext(id) {
  if (typeof id !== "string" || id.length !== REQUEST_ID_BYTES * 2 || LOWER_HEX.test(id)) {
    throw new Error("Invalid signing request ID.");
  }
  return ENCODER.encode(SIGN_CONTEXT_PREFIX + id);
}

export function taggedHeader(line) {
  if (!line.startsWith(WIRE_PREFIX)) return null;
  const id = line.slice(WIRE_PREFIX.length, TAG_BYTES - 1);
  if (id.length !== REQUEST_ID_BYTES * 2 || LOWER_HEX.test(id)) return null;
  const body = line[TAG_BYTES - 1] === " " ? line.slice(TAG_BYTES) : null;
  return { id, body };
}

export function parseInfo(body) {
  const match = /^INFO ([0-9]+\.[0-9]+\.[0-9]+) ML-DSA-65 ([A-Z_]+) DICE=(?:10|100)(?: BLIND=([01]))?(?: BLIND_TYPED=([01]))?(?: UPDATE=(0|1|TRIAL))?(?: SECURITY=(NONE|REHEARSAL|DEVELOPMENT|RELEASE))?$/.exec(body);
  if (!match || !DEVICE_STATES.has(match[2])) return null;
  const info = { version: match[1], state: match[2], legacy: false };
  if (match[3] !== undefined) info.blind = match[3] === "1"; // 0.10.0: blind signing setting
  if (match[4] !== undefined) info.blindTyped = match[4] === "1"; // 1.3.2: blind typed data setting
  // 1.4.0: "1" installs signed updates, "TRIAL" runs a just-installed version not yet confirmed by the PIN,
  // "0" cannot (the Arduino IDE build).
  if (match[5] !== undefined) info.update = match[5];
  // 1.4.4: the chip's protection: NONE, REHEARSAL (virtual eFuses, for tests), DEVELOPMENT or RELEASE.
  if (match[6] !== undefined) info.security = match[6];
  return info;
}

/** The address book a device holds (1.3.3), from its CONTACTS reply:
 *  "CONTACTS <count>[ <address: 40 hex><name: hex of 1 to 20 ASCII characters>]...". Null if malformed. */
export function parseContacts(body) {
  const match = /^CONTACTS ([0-9]{1,2})((?: [0-9a-f]{42,80})*)$/.exec(body);
  if (!match) return null;
  const items = match[2] ? match[2].slice(1).split(" ") : [];
  if (items.length !== Number(match[1]) || items.length > 32) return null;
  const list = [];
  for (const item of items) {
    if (item.length % 2) return null;
    const name = DECODER.decode(decodeHex(item.slice(40), (item.length - 40) / 2));
    if (!contactNameValid(name)) return null;
    list.push({ address: "0x" + item.slice(0, 40), name });
  }
  const unique = (key) => new Set(list.map(key)).size === list.length;
  return unique((c) => c.address) && unique((c) => c.name.toLowerCase()) ? list : null;
}

/** A contact name the wallet accepts (eth.js contactNameOk, firmware bvcc_contact_name_ok). */
function contactNameValid(name) {
  return typeof name === "string" && /^[A-Za-z0-9 .\-_'&#+()/]{1,20}$/.test(name) && !name.startsWith(" ") && !name.endsWith(" ") && !name.includes("  ");
}

/** The CONTACTS_ADD payload (1.3.4): "<count>" then, for each contact, " <address: 40 hex><name: hex of its ASCII>". */
export function contactsPayload(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 32) throw new Error("1 to 32 contacts.");
  return list.length + list.map(({ address, name }) => {
    const [a, n] = contactPayload(address, name).split(" ");
    return " " + a + n;
  }).join("");
}

/** The CONTACT_ADD payload: "<address: 40 lowercase hex> <name: hex of its ASCII>". */
export function contactPayload(address, name) {
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address) || !contactNameValid(name)) {
    throw new Error("Invalid contact.");
  }
  return address.slice(2).toLowerCase() + " " + toHex(ENCODER.encode(name));
}

export function parseLegacyInfo(line) {
  const match = /^INFO BVCC v([0-9]+\.[0-9]+[a-z]?\.[0-9]+) ML-DSA-65 STATE=([0-9]{1,2}) HEAP=[0-9]+ STACK_FREE=[0-9]+ RNG_MODE=ALWAYS RNG_STATUS=-?[0-9]+ HYBRID_TEST=1 DICE_REQUIRED=(?:10|100) VAULT_TEST=1$/.exec(line);
  if (!match || !LEGACY_STATES[Number(match[2])]) return null;
  return { version: match[1], state: LEGACY_STATES[Number(match[2])], legacy: true };
}

// Collect printable ASCII up to the longest legal frame. Discard a bad line through LF.
export class LineFramer {
  #bytes = new Uint8Array(MAX_RESPONSE_BYTES);
  #length = 0;
  #bad = false;
  #cr = false;

  push(chunk, onLine) {
    for (const byte of chunk) {
      if (byte === 10) {
        const line = DECODER.decode(this.#bytes.subarray(0, this.#length));
        const bad = this.#bad;
        this.#length = 0;
        this.#bad = false;
        this.#cr = false;
        if (line.length || bad) onLine(line, bad);
      } else if (!this.#bad) {
        if (this.#cr) this.#bad = true;
        else if (byte === 13) this.#cr = true;
        else if (byte < 32 || byte > 126 || this.#length === this.#bytes.length) this.#bad = true;
        else this.#bytes[this.#length++] = byte;
      }
    }
  }
}
