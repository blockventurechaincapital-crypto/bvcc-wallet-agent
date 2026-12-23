import {
  FIRMWARE_VERSION, MAX_MSG_REQUEST_BYTES, MAX_TYPED_REQUEST_BYTES, MAX_UOP_REQUEST_BYTES, WIRE_PREFIX,
  PUBLIC_KEY_BYTES, SIGNATURE_BYTES, LineFramer, decodeHex, makeRequestId, parseInfo, parseLegacyInfo,
  contactPayload, contactsPayload, parseContacts, taggedHeader, toHex,
} from "./protocol.js";
import { UPDATE_CHUNK, toBase64 } from "./update.js";

export const BAUD_RATE = 115200;
export const WCH_VENDOR_ID = 0x1a86;
// The USB serial ports of the supported boards: the ESP32-2432S028's WCH CH340 bridge and the
// ESP32-S3's own USB (Espressif vendor ID; the wallet firmware runs it as a TinyUSB CDC port).
export const ESPRESSIF_VENDOR_ID = 0x303a;
export const DEVICE_PORT_FILTERS = Object.freeze([
  Object.freeze({ usbVendorId: WCH_VENDOR_ID }),
  Object.freeze({ usbVendorId: ESPRESSIF_VENDOR_ID }),
]);
export function isDevicePort(info) {
  return DEVICE_PORT_FILTERS.some((f) => info?.usbVendorId === f.usbVendorId &&
    (f.usbProductId === undefined || info?.usbProductId === f.usbProductId));
}
const IO_TIMEOUT_MS = 4000;
// The wallet expires every request after 120 s. dApp messages are MSG (personal_sign) and
// permits TYPED (ERC-1271 / ERC-7739).
// An update waits for the review (120 s), then for the PIN, which only the 5-minute auto-lock ends.
const APPROVAL_TIMEOUT_MS = new Map([["BIND", 130000], ["UOP", 130000], ["MSG", 130000], ["TYPED", 130000], ["CONTACT_ADD", 130000],
  ["CONTACTS_ADD", 130000], ["UPDATE_END", 430000]]);
const FINAL_REPLY = new Map([["BIND", "BOUND"], ["UOP", "SIGNED_UOP"], ["MSG", "SIGNED_MSG"], ["TYPED", "SIGNED_TYPED"], ["CONTACT_ADD", "CONTACT_SAVED"],
  ["CONTACTS_ADD", "CONTACTS_SAVED"], ["UPDATE_END", "UPDATE_INSTALLED"]]);
// Firmware update steps with a one-line answer (1.4.0); UPDATE_END checks the whole image first.
const UPDATE_STEPS = new Set(["UPDATE_BEGIN", "UPDATE_DATA", "UPDATE_ABORT"]);
const UPDATE_CHECK_TIMEOUT_MS = 20000;
const ENCODER = new TextEncoder();
const PORT_OPTIONS = {
  baudRate: BAUD_RATE, dataBits: 8, stopBits: 1, parity: "none",
  flowControl: "none", bufferSize: 16384,
};
const DEVICE_ERRORS = new Map([
  ["BUSY", "Finish the current action on the wallet."],
  ["LOCKED", "Unlock the wallet on its touchscreen."],
  ["NO_KEY", "The wallet has no public key available. Check the touchscreen."],
  ["CRYPTO", "The wallet reported a cryptographic error."],
  ["MESSAGE_FORMAT", "The wallet rejected the message format."],
  ["COMMAND", "The wallet rejected the serial command."],
  ["REQUEST_FORMAT", "The wallet rejected the request format."],
  ["UNSUPPORTED_CHAIN", "The wallet signs for Ethereum (1), Arbitrum One (42161), Base (8453), BNB Chain (56), Polygon (137), Arbitrum Sepolia (421614) and Anvil (31337) only."],
  ["UNSUPPORTED_ENTRY_POINT", "The wallet signs for EntryPoint v0.9 only."],
  ["UNSUPPORTED_CALL", "The wallet signs 1 to 4 native-coin sends, ERC-20 transfers or approvals, Uniswap swaps of known tokens, Uniswap v4/v3 position calls and Aave V3 calls, in at most 8,192 bytes of callData; other calls only with BLIND SIGNING on (Settings > Security on the wallet), which turns itself off after one blind signature and when the wallet locks."],
  ["UNSUPPORTED_ACCOUNT", "The wallet signs only for the BVCC Quantum Wallet 1.0 account logic and factory it pins."],
  ["UNSUPPORTED_TYPED_DATA", "The wallet decodes only Permit2 PermitSingle and PermitBatch and EIP-2612 Permit typed data; other typed data only with BLIND TYPED DATA on (Settings > Security on the wallet)."],
  ["BLIND_TYPED_DATA_OFF", "The wallet does not decode this typed data. To sign it anyway, turn on BLIND TYPED DATA (Settings > Security on the wallet): it turns itself off after one blind signature and when the wallet locks."],
  ["CONTACT_SELF", "This is the wallet's own address: it is not saved as a contact."],
  ["CONTACT_NAME", "A contact name has 1 to 20 characters: letters, digits, spaces and . - _ ' & # + ( ) /."],
  ["CONTACT_NAME_TAKEN", "Another address on the wallet already has this name."],
  ["CONTACTS_FULL", "The wallet holds 32 contacts at most. Delete one on the wallet (Settings > Contacts) first."],
  ["CONTACTS_STORAGE", "The wallet could not write its contact list. Nothing was saved."],
  ["UNSUPPORTED_GAS", "Gas limits and preVerificationGas must be below 2^64."],
  ["UNSUPPORTED_NONCE", "The wallet signs nonce key 0 only."],
  ["INVALID_EXPIRY", "The request has no expiry."],
  ["UPDATE_UNSUPPORTED", "This firmware cannot install updates: flash the new version over USB (grabar-idf.bat or grabar-idf-s3.bat)."],
  ["UPDATE_SIZE", "The firmware file does not have the size the wallet expects. Nothing was installed."],
  ["UPDATE_WRITE", "The wallet could not write the new firmware. Nothing was installed."],
  ["UPDATE_HASH", "The firmware arrived damaged. Nothing was installed."],
  ["UPDATE_SIGNATURE", "The file is not a firmware for this board signed with a key the wallet trusts. Nothing was installed."],
  ["UPDATE_PROGRAM", "The file is a signed image of another program. Nothing was installed."],
  ["UPDATE_NOT_NEWER", "The wallet installs newer versions only."],
  ["UPDATE_NOT_STARTED", "No update is in progress on the wallet."],
  ["UPDATE_CANCELLED", "The update was cancelled on the wallet."],
  ["UPDATE_INSTALL", "The wallet could not select the new version. Nothing was installed."],
  ["UPDATE_INTERNAL", "The wallet could not check the update. Nothing was installed."],
]);

/** A 0x-prefixed value of `bytes` bytes as bare lowercase hex, or "" if invalid. */
function bareHex(value, bytes) {
  return typeof value === "string" && new RegExp("^0x[0-9a-fA-F]{" + bytes * 2 + "}$").test(value)
    ? value.slice(2).toLowerCase() : "";
}
const DEVICE_NOTICES = new Set([
  "READY", "LOCKED", "ERROR CRYPTO", "HOLD_REQUIRED",
  "PIN_SETUP_REQUIRED", "PIN_ATTEMPTS_EXHAUSTED", "SETUP_REQUIRED",
  "AUTO_LOCKED", "VAULT_ERASED", "ACCOUNT_ERASED",
]);

export class WalletError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class WalletSerial {
  #port;
  #log;
  #onLost;
  #framer = new LineFramer();
  #reader;
  #writer;
  #readJob;
  #closeJob;
  #request;
  #opened = false;
  #closed = false;

  constructor(port, { log = () => {}, onLost = () => {} } = {}) {
    this.#port = port;
    this.#log = log;
    this.#onLost = onLost;
  }

  async open() {
    await this.#port.open(PORT_OPTIONS);
    this.#opened = true;
    try {
      this.#reader = this.#port.readable.getReader();
      this.#writer = this.#port.writable.getWriter();
      this.#port.addEventListener("disconnect", this.#transportLost);
      this.#readJob = this.#read();
      this.#log("SYS", "USB serial opened at 115200 baud.");
    } catch (error) {
      await this.close().catch(() => {});
      throw error;
    }
  }

  async detect() {
    try {
      return await this.info();
    } catch (error) {
      if (error.code !== "NO_RESPONSE") throw error;
      // The untagged query is for compatibility diagnostics only.
      const legacy = await this.info({ legacy: true });
      return legacy.version === FIRMWARE_VERSION ? this.info() : legacy;
    }
  }

  info({ legacy = false, quiet = false } = {}) {
    return this.#send(legacy ? "LEGACY_INFO" : "INFO", { quiet });
  }

  publicKey() {
    return this.#send("PUBKEY");
  }

  /** The wallet's contacts (1.3.3): [{ address (lowercase), name }]. Needs an unlocked wallet. */
  contacts() {
    return this.#send("CONTACTS", { quiet: true });
  }

  /**
   * Proposes a contact. The wallet shows the name and the full address; only HOLD SAVE on it stores
   * the contact. Resolves when it is saved, rejects with REJECTED, TIMEOUT or a CONTACT_* error.
   */
  addContact(address, name, onProgress) {
    let payload;
    try {
      payload = contactPayload(address, name);
    } catch {
      return Promise.reject(new WalletError("REQUEST_FORMAT", "Invalid contact."));
    }
    return this.#send("CONTACT_ADD", { payload, final: "CONTACT_SAVED " + payload.slice(0, 40), onProgress });
  }

  /**
   * Proposes several contacts at once (1.3.4): the wallet shows them all (SAVE CONTACTS) and stores them
   * only after one HOLD SAVE. Resolves when they are saved; a CONTACT_* error names the first refused.
   */
  addContacts(list, onProgress) {
    let payload;
    try {
      payload = contactsPayload(list);
    } catch {
      return Promise.reject(new WalletError("REQUEST_FORMAT", "Invalid contacts."));
    }
    return this.#send("CONTACTS_ADD", { payload, final: "CONTACTS_SAVED " + list.length, onProgress });
  }

  /**
   * BVCC-MSG-v1 request (bytes, eth.js packMessageRequest). The reply must name the wallet
   * and digest the caller computed (`expected`, eth.js reviewMessageRequest), or it is discarded.
   */
  signMessage(request, expected, onProgress) {
    const wallet = bareHex(expected?.wallet, 20);
    const digest = bareHex(expected?.digest, 32);
    if (!(request instanceof Uint8Array) || request.length < 51 || request.length > MAX_MSG_REQUEST_BYTES
      || !wallet || !digest) {
      return Promise.reject(new WalletError("REQUEST_FORMAT", "Invalid message request."));
    }
    return this.#send("MSG", { payload: toHex(request), final: "SIGNED_MSG " + wallet + " " + digest + " ", onProgress });
  }

  /** BVCC-TYPED-v1 request (eth.js packTypedRequest), checked like signMessage. */
  signTyped(request, expected, onProgress) {
    const wallet = bareHex(expected?.wallet, 20);
    const digest = bareHex(expected?.digest, 32);
    if (!(request instanceof Uint8Array) || request.length < 49 || request.length > MAX_TYPED_REQUEST_BYTES
      || !wallet || !digest) {
      return Promise.reject(new WalletError("REQUEST_FORMAT", "Invalid typed-data request."));
    }
    return this.#send("TYPED", { payload: toHex(request), final: "SIGNED_TYPED " + wallet + " " + digest + " ", onProgress });
  }

  /**
   * Wallet binding for `factory` / `implementation`. The reply must name the wallet and
   * public key hash the console computed (`expected`), or it is discarded.
   */
  bind(factory, implementation, expected, onProgress) {
    const f = bareHex(factory, 20);
    const i = bareHex(implementation, 20);
    const wallet = bareHex(expected?.wallet, 20);
    const keyHash = bareHex(expected?.publicKeyHash, 32);
    if (!f || !i || !wallet || !keyHash) {
      return Promise.reject(new WalletError("REQUEST_FORMAT", "Invalid wallet binding request."));
    }
    return this.#send("BIND", { payload: f + " " + i, final: "BOUND " + wallet + " " + keyHash + " ", onProgress });
  }

  /**
   * BVCC-UOP-v1 request (bytes). The reply must name the sender and userOpHash the
   * console computed (`expected`), or it is discarded.
   */
  signUserOp(request, expected, onProgress) {
    const sender = bareHex(expected?.sender, 20);
    const opHash = bareHex(expected?.userOpHash, 32);
    if (!(request instanceof Uint8Array) || request.length < 204 || request.length > MAX_UOP_REQUEST_BYTES
      || !sender || !opHash) {
      return Promise.reject(new WalletError("REQUEST_FORMAT", "Invalid UserOperation request."));
    }
    return this.#send("UOP", {
      payload: toHex(request), final: "SIGNED_UOP " + sender + " " + opHash + " ", onProgress,
    });
  }

  /**
   * Sends a signed firmware file (firmware 1.4.0). The wallet checks it (SHA-256, image, signature, program,
   * newer version) and shows UPDATE FIRMWARE; only HOLD INSTALL and the PIN install it, then it restarts.
   * `image` is update.js inspectFirmware(bytes). onProgress("SENDING", sent, total), then "PENDING" and
   * "HOLD_REQUIRED". Resolves with { version } once installed; rejects with REJECTED, TIMEOUT or UPDATE_*.
   * @param {Uint8Array} bytes
   * @param {{ size: number, sha256: string, version: string }} image
   * @param {(event: string, sent?: number, total?: number) => void} [onProgress]
   */
  async updateFirmware(bytes, image, onProgress = () => {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== image?.size || !/^[0-9a-f]{64}$/.test(image?.sha256 ?? "")
      || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(image?.version ?? "")) {
      throw new WalletError("REQUEST_FORMAT", "Invalid firmware file.");
    }
    this.#log("TX", "UPDATE · " + bytes.length + " bytes, v" + image.version);
    await this.#send("UPDATE_BEGIN", { payload: String(bytes.length), final: "UPDATE_READY 0", quiet: true });
    try {
      for (let offset = 0; offset < bytes.length; offset += UPDATE_CHUNK) {
        const chunk = bytes.subarray(offset, offset + UPDATE_CHUNK);
        const next = offset + chunk.length;
        await this.#send("UPDATE_DATA", { payload: offset + " " + toBase64(chunk), final: "UPDATE_OK " + next, quiet: true });
        onProgress("SENDING", next, bytes.length);
      }
    } catch (error) {
      if (error?.code !== "DISCONNECTED") await this.#send("UPDATE_ABORT", { final: "UPDATE_ABORTED", quiet: true }).catch(() => {});
      throw error;
    }
    await this.#send("UPDATE_END", {
      payload: image.sha256, final: "UPDATE_INSTALLED " + image.version, onProgress, ioTimeout: UPDATE_CHECK_TIMEOUT_MS,
    });
    return { version: image.version };
  }

  close(reason = new WalletError("DISCONNECTED", "The USB connection was closed.")) {
    if (this.#closeJob) return this.#closeJob;
    this.#closed = true;
    if (this.#request) this.#settle(this.#request, reason);
    this.#port.removeEventListener("disconnect", this.#transportLost);
    this.#closeJob = this.#release();
    return this.#closeJob;
  }

  async #release() {
    await Promise.allSettled([this.#reader?.cancel(), this.#writer?.abort()]);
    if (this.#readJob) await this.#readJob;
    else this.#reader?.releaseLock();
    this.#writer?.releaseLock();
    if (this.#opened) await this.#port.close();
  }

  #transportLost = () => {
    if (this.#closed) return;
    this.#log("SYS", "USB serial connection lost.");
    void this.close(new WalletError("DISCONNECTED", "The wallet was disconnected.")).catch(() => {});
    this.#onLost(this);
  };

  async #read() {
    try {
      while (!this.#closed) {
        const { value, done } = await this.#reader.read();
        if (done || this.#closed) break;
        this.#framer.push(value, (line, bad) => this.#onLine(line, bad));
      }
    } catch {
      // A stream error invalidates the entire connection and its outstanding request.
    } finally {
      this.#reader.releaseLock();
    }
    this.#transportLost();
  }

  #send(verb, { payload, final, onProgress = () => {}, quiet = false, ioTimeout = IO_TIMEOUT_MS } = {}) {
    if (!this.#writer || this.#closed) {
      return Promise.reject(new WalletError("DISCONNECTED", "Connect the wallet first."));
    }
    if (this.#request) {
      return Promise.reject(new WalletError("BUSY", "A serial request is still in progress."));
    }
    const id = verb === "LEGACY_INFO" ? null : makeRequestId();
    const line = id ? WIRE_PREFIX + id + " " + verb + (payload ? " " + payload : "") : "INFO";
    return new Promise((resolve, reject) => {
      const request = { verb, id, quiet, resolve, reject, onProgress, pending: false, final };
      this.#request = request;
      this.#arm(request, ioTimeout);
      if (!quiet) this.#log("TX", this.#label(request));
      this.#writer.write(ENCODER.encode(line + "\n")).catch(this.#transportLost);
    });
  }

  #label(request, event = request.verb) {
    return request.id ? event + " · " + request.id.slice(0, 8) : event;
  }

  #arm(request, delay) {
    clearTimeout(request.timer);
    request.timer = setTimeout(() => {
      this.#log("SYS", this.#label(request) + " timed out.");
      const message = APPROVAL_TIMEOUT_MS.has(request.verb)
        ? "No signature was received. Check the wallet screen before trying again."
        : "The wallet did not answer the serial request.";
      this.#settle(request, new WalletError("NO_RESPONSE", message));
    }, delay);
  }

  #settle(request, error, result) {
    if (this.#request !== request) return;
    clearTimeout(request.timer);
    this.#request = null;
    if (error) request.reject(error);
    else request.resolve(result);
  }

  #onLine(line, bad) {
    if (this.#closed) return;
    const request = this.#request;
    const tagged = taggedHeader(line);
    if (!tagged) {
      const legacy = !bad && request?.verb === "LEGACY_INFO" && parseLegacyInfo(line);
      if (legacy) {
        if (!request.quiet) this.#log("RX", "Legacy firmware information.");
        this.#settle(request, null, legacy);
      } else if (bad) {
        this.#log("RX", "Discarded a malformed or overlong serial line.");
      } else if (DEVICE_NOTICES.has(line)) {
        this.#log("RX", "Device event " + line);
      } else if (line.startsWith(WIRE_PREFIX)) {
        this.#log("RX", "Discarded a frame with an invalid request ID.");
      }
      return;
    }
    if (request?.id !== tagged.id) {
      this.#log("RX", "Discarded an unsolicited or stale response.");
      return;
    }
    try {
      if (bad || tagged.body === null) throw new Error("Malformed frame.");
      this.#accept(request, tagged.body);
    } catch {
      this.#log("RX", this.#label(request, "Malformed or mismatched " + request.verb + " response"));
      this.#settle(request, new WalletError("PROTOCOL", "The wallet returned a malformed or mismatched response."));
    }
  }

  #accept(request, body) {
    if (body.startsWith("ERROR ")) {
      const code = body.slice(6);
      if (!DEVICE_ERRORS.has(code)) throw new Error("Unknown device error.");
      this.#log("RX", this.#label(request, "ERROR " + code));
      this.#settle(request, new WalletError(code, DEVICE_ERRORS.get(code)));
      return;
    }
    if (request.verb === "INFO") {
      const info = parseInfo(body);
      if (!info) throw new Error("Invalid device information.");
      if (!request.quiet) this.#log("RX", this.#label(request, "INFO " + info.state));
      this.#settle(request, null, info);
      return;
    }
    if (request.verb === "CONTACTS") {
      const list = parseContacts(body);
      if (!list) throw new Error("Invalid contact list.");
      this.#settle(request, null, list);
      return;
    }
    if (UPDATE_STEPS.has(request.verb)) {
      if (body !== request.final) throw new Error("Unexpected update response.");
      this.#settle(request, null, body);
      return;
    }
    if (request.verb === "PUBKEY" && body.startsWith("PUBKEY ")) {
      const key = decodeHex(body.slice(7), PUBLIC_KEY_BYTES);
      this.#log("RX", this.#label(request, "PUBKEY · 1952 bytes"));
      this.#settle(request, null, key);
      return;
    }
    if (!APPROVAL_TIMEOUT_MS.has(request.verb)) throw new Error("Unexpected response type.");
    if (!request.pending) {
      if (body !== "PENDING") throw new Error("Missing physical approval stage.");
      request.pending = true;
      this.#arm(request, APPROVAL_TIMEOUT_MS.get(request.verb));
      this.#log("RX", this.#label(request, body));
      request.onProgress(body);
      return;
    }
    if (body === "HOLD_REQUIRED") {
      this.#log("RX", this.#label(request, body));
      request.onProgress(body);
      return;
    }
    if (body === "REJECTED" || body === "TIMEOUT") {
      this.#log("RX", this.#label(request, body));
      const message = body === "REJECTED" ? "The request was rejected on the wallet."
        : "The wallet's 120-second approval window expired.";
      this.#settle(request, new WalletError(body, message));
      return;
    }
    if (request.verb === "CONTACT_ADD" || request.verb === "CONTACTS_ADD" || request.verb === "UPDATE_END") {
      if (body !== request.final) throw new Error("Unexpected response type or content.");
      this.#log("RX", this.#label(request, FINAL_REPLY.get(request.verb)));
      this.#settle(request, null, { requestId: request.id });
      return;
    }
    if (!body.startsWith(request.final)) throw new Error("Unexpected response type or content.");
    const signature = decodeHex(body.slice(request.final.length), SIGNATURE_BYTES);
    this.#log("RX", this.#label(request, FINAL_REPLY.get(request.verb) + " · 3309 bytes"));
    this.#settle(request, null, { requestId: request.id, signature });
  }
}
