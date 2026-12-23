'use client'
import { useSyncExternalStore } from 'react'
import type { Hex } from 'viem'
import { FIRMWARE_VERSION, firmwareCompatible } from './protocol.js'
import { PROGRAMS, boardProgram, compareVersions } from './update.js'
import { DEVICE_PORT_FILTERS, ESPRESSIF_VENDOR_ID, WalletError, WalletSerial, isDevicePort } from './serial.js'
import { setContacts } from './eth.js'
import { publicKeyFingerprint } from './verify.js'
import { quantumKeyHash } from './contracts'

/**
 * One USB session with the BVCC Quantum Wallet, shared by every page of the app (module
 * state survives client-side navigation). The device is reached over Web Serial: the user
 * picks its port once (`connectDevice(true)`, inside a click); after a reload the browser
 * remembers that grant and `connectDevice(false)` reopens it without asking.
 *
 * The session only holds the device's PUBLIC key: everything secret stays on the device,
 * which shows every request on its own screen and signs only after a physical approval.
 */

/** The subset of Web Serial the app uses (not in TypeScript's DOM library yet). */
type SerialPortLike = { getInfo(): { usbVendorId?: number; usbProductId?: number } }
type SerialLike = {
  requestPort(options: { filters: { usbVendorId: number; usbProductId?: number }[] }): Promise<SerialPortLike>
  getPorts(): Promise<SerialPortLike[]>
}

function webSerial(): SerialLike | null {
  if (typeof navigator === 'undefined' || !window.isSecureContext) return null
  return (navigator as Navigator & { serial?: SerialLike }).serial ?? null
}

export function isWebSerialAvailable(): boolean {
  return webSerial() !== null
}

const noSubscription = () => () => {}

/** isWebSerialAvailable() for rendering: assumed true on the server and while hydrating, so the
 *  server HTML and the first client render match; the real answer follows right after. */
export function useWebSerialAvailable(): boolean {
  return useSyncExternalStore(noSubscription, isWebSerialAvailable, () => true)
}

/**
 * The supported boards, told apart by their USB port: the ESP32-2432S028 (2.8") talks through a
 * WCH CH340 bridge, the ESP32-S3 3.5" through the chip's own USB Serial/JTAG. Display only.
 */
export type DeviceBoard = 'cyd28' | 's335'

const BOARD_KEY = 'bvcc.quantum.board'

/** The board connected last on this browser (for the picture shown before connecting). */
export function lastDeviceBoard(): DeviceBoard {
  try {
    return window.localStorage.getItem(BOARD_KEY) === 's335' ? 's335' : 'cyd28'
  } catch {
    return 'cyd28'
  }
}

export type DeviceIdentity = {
  /** Board model, from the USB port. */
  board: DeviceBoard
  publicKey: Uint8Array
  /** keccak256(publicKey): the CREATE2 salt of the wallet. */
  keyHash: Hex
  /** SHA-256 of the public key, lowercase hex without 0x: the fingerprint the device shows. */
  fingerprint: string
  firmware: string
  /** The device installs signed firmware updates over USB (firmware 1.4.0, ESP-IDF build: INFO UPDATE=1). */
  updates: boolean
  /** How its chip is protected (firmware 1.4.4, INFO SECURITY=); null when an older firmware does not say. */
  security: 'NONE' | 'REHEARSAL' | 'DEVELOPMENT' | 'RELEASE' | null
  /** Secure boot and flash encryption are on: it runs and installs only the secure build, signed by BVCC. */
  secured: boolean
  /** Its firmware is older than this app signs with (another major or minor version): it can only be updated. */
  outdated: boolean
}

/** A signed firmware file, as update.js inspectFirmware() reads it. */
export type FirmwareImage = {
  chip: number; board: string; project: string; version: string; size: number; sha256: string; keys: string[]
}

/** Error codes of the device (lib/quantum/serial.js DEVICE_ERRORS) plus the app's own. */
export class QuantumDeviceError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/** A contact saved on the device (firmware 1.3.3): its screens show "Contact: <name>" under that address. */
export type DeviceContact = { address: string; name: string }

/** `blind` and `blindTyped`: the device's BLIND SIGNING and BLIND TYPED DATA settings (INFO BLIND=1,
 *  BLIND_TYPED=1 from firmware 1.3.2), as last read. `contacts`: its address book as last read (null
 *  until an unlocked device was asked), which eth.js also uses to preview the device's screens. */
type Session = {
  serial: WalletSerial; identity: DeviceIdentity; blind: boolean; blindTyped: boolean; contacts: DeviceContact[] | null
}

let session: Session | null = null
let connecting: Promise<DeviceIdentity> | null = null
let polling: Promise<string | null> | null = null
/** When deviceFor() last handed out the port: a signing request follows it right away. */
let lastUse = 0
/** The port carries one request at a time, so state polling keeps away from a signature this long. */
const POLL_QUIET_MS = 4000
const listeners = new Set<() => void>()

function notify() {
  for (const l of listeners) l()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function currentDevice(): DeviceIdentity | null {
  return session?.identity ?? null
}

/** The connected device's identity, re-rendering when it connects or disconnects. */
export function useQuantumDevice(): DeviceIdentity | null {
  return useSyncExternalStore(subscribe, currentDevice, () => null)
}

function asDeviceError(error: unknown): QuantumDeviceError {
  if (error instanceof QuantumDeviceError) return error
  if (error instanceof WalletError) return new QuantumDeviceError(String(error.code), error.message)
  if (error instanceof DOMException && error.name === 'NotFoundError') {
    return new QuantumDeviceError('CANCELLED', 'No serial port was selected.')
  }
  return new QuantumDeviceError('PORT',
    'Could not open the device. Check the USB cable and close any other program using the port (Arduino Serial Monitor, the web console).')
}

async function open(port: SerialPortLike): Promise<DeviceIdentity> {
  if (!isDevicePort(port.getInfo())) {
    throw new QuantumDeviceError('PORT',
      'Select the USB serial port of the BVCC Quantum Wallet (WCH CH340, or USB JTAG/serial on the ESP32-S3).')
  }
  const serial = new WalletSerial(port, {
    onLost: () => {
      if (session?.serial === serial) { session = null; setContacts([]); notify() }
    },
  })
  try {
    await serial.open()
    const info = await serial.detect()
    // Firmware 1.4.x signs here; an older one that installs signed updates connects for its update only.
    const updates = !info.legacy && info.update === '1'
    const outdated = info.legacy || !firmwareCompatible(info.version)
    if (outdated && !(updates && compareVersions(info.version, FIRMWARE_VERSION) < 0)) {
      throw new QuantumDeviceError('FIRMWARE', `The device runs firmware ${info.version}; this app needs ${FIRMWARE_VERSION}.`)
    }
    if (info.state !== 'READY') {
      // A board without a wallet yet (just installed, or erased) shows CREATE WALLET / RESTORE WALLET.
      const code = info.state === 'PIN_REQUIRED' ? 'LOCKED' : info.state === 'SETUP' || info.state === 'PIN_SETUP' ? 'SETUP' : 'BUSY'
      throw new QuantumDeviceError(code, deviceStateMessage(info.state))
    }
    const publicKey: Uint8Array = await serial.publicKey()
    const board: DeviceBoard = port.getInfo().usbVendorId === ESPRESSIF_VENDOR_ID ? 's335' : 'cyd28'
    try { window.localStorage.setItem(BOARD_KEY, board) } catch { /* private mode: picture only */ }
    const identity: DeviceIdentity = {
      board,
      publicKey,
      keyHash: quantumKeyHash(publicKey),
      fingerprint: await publicKeyFingerprint(publicKey),
      firmware: info.version,
      updates,
      security: info.security ?? null,
      secured: info.security === 'DEVELOPMENT' || info.security === 'RELEASE',
      outdated,
    }
    if (session) await session.serial.close().catch(() => {})
    const contacts: DeviceContact[] = outdated ? [] : await serial.contacts()
    setContacts(contacts)
    session = { serial, identity, blind: info.blind === true, blindTyped: info.blindTyped === true, contacts }
    notify()
    return identity
  } catch (error) {
    await serial.close().catch(() => {})
    throw asDeviceError(error)
  }
}

export function deviceStateMessage(state: string): string {
  switch (state) {
    case 'PIN_REQUIRED': return 'Unlock the device with its PIN on the touchscreen.'
    case 'LOCKED': return 'Unlock the device on its touchscreen.'
    case 'PENDING': return 'The device is showing another request. Approve or reject it there first.'
    case 'RESULT': return 'Tap DONE on the device first.'
    case 'PIN_EXHAUSTED': return 'The device reports that all PIN attempts are exhausted.'
    case 'MENU': return 'Close the menu on the device first.'
    case 'SETUP':
    case 'PIN_SETUP': return 'The device has no wallet yet: create or restore it on the device first.'
    default: return 'Finish the action shown on the device first.'
  }
}

/**
 * Connects to the device. `prompt` = ask the user to pick the port (only inside a click);
 * otherwise reopen a port the user granted before, if there is exactly one.
 */
export function connectDevice(prompt: boolean): Promise<DeviceIdentity> {
  if (session) return Promise.resolve(session.identity)
  if (connecting) return connecting
  const serialApi = webSerial()
  if (!serialApi) {
    return Promise.reject(new QuantumDeviceError('UNSUPPORTED',
      'This browser cannot reach USB serial devices. Use Chrome or Edge on a computer, over HTTPS or localhost.'))
  }
  connecting = (async () => {
    let port: SerialPortLike | undefined
    if (prompt) {
      try {
        port = await serialApi.requestPort({ filters: [...DEVICE_PORT_FILTERS] })
      } catch (error) {
        throw asDeviceError(error)
      }
    } else {
      const granted = (await serialApi.getPorts()).filter((p) => isDevicePort(p.getInfo()))
      if (granted.length !== 1) throw new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.')
      port = granted[0]
    }
    return open(port)
  })().finally(() => { connecting = null })
  return connecting
}

export async function disconnectDevice(): Promise<void> {
  const s = session
  session = null
  setContacts([])
  notify()
  if (s) await s.serial.close().catch(() => {})
}

/**
 * The open session of the device that owns `keyHash`, reconnecting to a granted port if
 * needed. Fails with NOT_CONNECTED or WRONG_DEVICE, which the UI turns into a prompt.
 */
export async function deviceFor(keyHash: Hex): Promise<WalletSerial> {
  if (!session) {
    try {
      await connectDevice(false)
    } catch (error) {
      const e = asDeviceError(error)
      throw e.code === 'PORT' ? new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.') : e
    }
  }
  const s = session
  if (!s) throw new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.')
  if (s.identity.keyHash.toLowerCase() !== keyHash.toLowerCase()) {
    throw new QuantumDeviceError('WRONG_DEVICE', 'The connected device does not own this wallet.')
  }
  if (s.identity.outdated) {
    throw new QuantumDeviceError('FIRMWARE', `The device runs firmware ${s.identity.firmware}; this app needs ${FIRMWARE_VERSION}.`)
  }
  lastUse = Date.now()
  if (polling) await polling // a state poll in flight would make this request fail as BUSY
  const info = await s.serial.info({ quiet: true }).catch((error: unknown) => { throw asDeviceError(error) })
  lastUse = Date.now()
  if (info.state !== 'READY') throw new QuantumDeviceError('BUSY', deviceStateMessage(info.state))
  s.blind = info.blind === true
  s.blindTyped = info.blindTyped === true
  // The contacts too, so the preview of the next request shows the names the device will show.
  const contacts: DeviceContact[] = await s.serial.contacts().catch((error: unknown) => { throw asDeviceError(error) })
  lastUse = Date.now()
  setContacts(contacts)
  s.contacts = contacts
  notify()
  return s.serial
}

/** Whether the connected device has BLIND SIGNING or BLIND TYPED DATA on, as last read (connect, signing, state polls). */
export function useDeviceBlind(): boolean {
  return useSyncExternalStore(subscribe, () => session !== null && (session.blind || session.blindTyped), () => false)
}

/** The connected device's contacts as last read, or null (no device). */
export function deviceContacts(): DeviceContact[] | null {
  return session?.contacts ?? null
}

/** The connected device's contacts, re-rendering when they are read again. */
export function useDeviceContacts(): DeviceContact[] | null {
  return useSyncExternalStore(subscribe, deviceContacts, () => null)
}

/** Records a contact the device just saved (it shows SAVED for a few seconds, so it cannot be asked yet). */
export function rememberDeviceContact(address: string, name: string): void {
  const s = session
  if (!s) return
  const list = (s.contacts ?? []).filter((c) => c.address.toLowerCase() !== address.toLowerCase())
  const at = (s.contacts ?? []).findIndex((c) => c.address.toLowerCase() === address.toLowerCase())
  const entry = { address: address.toLowerCase(), name }
  if (at >= 0) list.splice(at, 0, entry)
  else list.push(entry)
  s.contacts = list
  setContacts(list)
  notify()
}

/**
 * The connected device's state (READY, MENU, PIN_REQUIRED…), for display only. Null when there is
 * no device, when it does not answer, or when the port is in use: it never delays or breaks a
 * signature, and asking does not count as activity for the device's auto-lock.
 */
export function pollDeviceState(): Promise<string | null> {
  const s = session
  if (!s || Date.now() - lastUse < POLL_QUIET_MS) return Promise.resolve(null)
  polling ??= s.serial.info({ quiet: true })
    .then((info: { state: string; blind?: boolean; blindTyped?: boolean }) => {
      // The blind settings too: the device turns them off by itself after one blind signature.
      if (session === s && (s.blind !== (info.blind === true) || s.blindTyped !== (info.blindTyped === true))) {
        s.blind = info.blind === true
        s.blindTyped = info.blindTyped === true
        notify()
      }
      return info.state
    }, () => null)
    .finally(() => { polling = null })
  return polling ?? Promise.resolve(null)
}

/** Whether the device accepts calls it cannot decode (Settings > Security > BLIND SIGNING), as
 *  read by the last deviceFor(). The device enforces its own setting; this only lets the app
 *  apply the same rule before it sends anything. */
export function deviceBlindSigning(): boolean {
  return session?.blind === true
}

/** Whether the device signs EIP-712 data it cannot decode (Settings > Security > BLIND TYPED DATA), as
 *  read by the last deviceFor(): the app sends such data only then, and the device enforces it again. */
export function deviceBlindTypedData(): boolean {
  return session?.blindTyped === true
}

export { asDeviceError }

/** The chip of each board (the image header's chip ID). */
const BOARD_CHIP: Record<DeviceBoard, number> = { cyd28: 0, s335: 9 }

/** Why `image` cannot go to the connected device, as an error code (quantum.err.*), or null. */
export function firmwareImageProblem(identity: DeviceIdentity, image: FirmwareImage): string | null {
  if (!identity.updates) return 'UPDATE_UNSUPPORTED'
  if (image.chip !== BOARD_CHIP[identity.board]) return 'UPDATE_WRONG_BOARD'
  if (!(Object.values(PROGRAMS) as string[]).includes(image.project)) return 'UPDATE_PROGRAM'
  try {
    if (image.project !== boardProgram(identity.secured || identity.security === 'REHEARSAL', identity.firmware)) return 'UPDATE_WRONG_BUILD'
    if (compareVersions(image.version, identity.firmware) <= 0) return 'UPDATE_NOT_NEWER'
  } catch {
    return 'UPDATE_PROGRAM'
  }
  return null
}

export type FirmwareUpdateStage =
  | { stage: 'sending'; sent: number; total: number }
  | { stage: 'review' }  // the device checked the file and shows UPDATE FIRMWARE
  | { stage: 'hold' }    // INSTALL was released too soon

/**
 * Sends a signed firmware file to the connected device (firmware 1.4.0). The device checks it all again,
 * shows UPDATE FIRMWARE and installs it only after HOLD INSTALL and its PIN; then it restarts with the new
 * version on trial, so the session ends here. Resolves with the version installed.
 */
export async function updateDeviceFirmware(bytes: Uint8Array, image: FirmwareImage,
  onStage: (stage: FirmwareUpdateStage) => void): Promise<string> {
  const s = session
  if (!s) throw new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.')
  const problem = firmwareImageProblem(s.identity, image)
  if (problem) throw new QuantumDeviceError(problem, 'This firmware file cannot be installed on this device.')
  lastUse = Date.now()
  if (polling) await polling
  const info = await s.serial.info({ quiet: true }).catch((error: unknown) => { throw asDeviceError(error) })
  if (info.state !== 'READY') throw new QuantumDeviceError('BUSY', deviceStateMessage(info.state))
  // Long silences (the review, the PIN) must not let the state polls in: they would only get BUSY.
  const keepQuiet = window.setInterval(() => { lastUse = Date.now() }, 1000)
  try {
    await s.serial.updateFirmware(bytes, image, (event: string, sent?: number, total?: number) => {
      lastUse = Date.now()
      if (event === 'SENDING') onStage({ stage: 'sending', sent: sent ?? 0, total: total ?? bytes.length })
      else if (event === 'PENDING') onStage({ stage: 'review' })
      else if (event === 'HOLD_REQUIRED') onStage({ stage: 'hold' })
    })
  } catch (error) {
    throw asDeviceError(error)
  } finally {
    window.clearInterval(keepQuiet)
  }
  // The device restarts now: its port closes (S3) or it comes back locked (2.8").
  await disconnectDevice()
  return image.version
}
