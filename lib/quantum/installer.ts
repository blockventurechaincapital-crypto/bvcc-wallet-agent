'use client'
import { md5Hex } from './md5'
import { PROGRAMS, inspectFirmware, signingKey } from './update.js'
import type { DeviceBoard } from './device'

/**
 * First installation of the BVCC Quantum Wallet firmware from the browser (esptool-js over Web Serial):
 * for a board as it comes from the factory, or one to start again. The files and their SHA-256 come from
 * public/firmware/manifest.json ("install"); each is checked before anything is written.
 *
 * Two modes:
 *  - "open": no eFuses. Reversible: any firmware can be flashed afterwards, the Arduino IDE build included.
 *  - "secure": the bootloader turns on secure boot and flash encryption at the first start, burning the
 *    chip's eFuses for ever.
 * Each is offered only when the manifest lists it, and only with an app signed by a BVCC release key.
 * Both erase the whole flash first: a wallet on the board is deleted (its 24 words restore it).
 */

export type InstallMode = 'open' | 'secure'
export type InstallFile = { file: string; address: number; size: number; sha256: string }
export type InstallImage = { board: DeviceBoard; mode: InstallMode; version: string; files: InstallFile[] }

/** The chip each board carries, as esptool-js names it. */
const BOARD_CHIP: Record<DeviceBoard, string> = { cyd28: 'ESP32', s335: 'ESP32-S3' }
/** The USB vendor of each board's port in download mode: the 2.8-inch board's CH340, the S3's own USB. */
const BOARD_VENDOR: Record<DeviceBoard, number> = { cyd28: 0x1a86, s335: 0x303a }

export async function installImages(): Promise<InstallImage[]> {
  const res = await fetch('/firmware/manifest.json', { cache: 'no-store' }).catch(() => null)
  if (!res?.ok) return []
  const m = await res.json().catch(() => null) as { install?: Record<string, Record<string, Partial<InstallImage>>> } | null
  const out: InstallImage[] = []
  for (const [board, modes] of Object.entries(m?.install ?? {})) {
    if (board !== 'cyd28' && board !== 's335') continue
    for (const [mode, e] of Object.entries(modes ?? {})) {
      if ((mode !== 'open' && mode !== 'secure') || typeof e?.version !== 'string' || !Array.isArray(e.files)) continue
      const files = e.files.filter((f): f is InstallFile => typeof f?.file === 'string' && /^[\w./-]+\.bin$/.test(f.file) && !f.file.includes('..')
        && Number.isSafeInteger(f.address) && Number.isSafeInteger(f.size) && /^[0-9a-f]{64}$/.test(f.sha256 ?? ''))
      if (files.length === e.files.length && files.length > 0) out.push({ board, mode, version: e.version, files })
    }
  }
  return out
}

export class InstallError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export type InstallStage =
  | { stage: 'download'; done: number; total: number }
  | { stage: 'connect' }
  | { stage: 'checked'; chip: string }
  | { stage: 'write'; done: number; total: number }
  | { stage: 'reset' }

type SerialPortLike = { getInfo(): { usbVendorId?: number; usbProductId?: number } }

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Asks for the board's port (inside a click), then downloads and checks the files, checks the chip and
 * its eFuses, erases the flash and writes the image. `log` receives esptool-js's own messages.
 */
export async function installFirmware(image: InstallImage, onStage: (s: InstallStage) => void,
  log: (line: string) => void): Promise<void> {
  const serial = (navigator as Navigator & { serial?: { requestPort(o: unknown): Promise<SerialPortLike> } }).serial
  if (!serial) throw new InstallError('UNSUPPORTED', 'This browser cannot reach USB serial devices.')
  // The port first: the browser allows the picker only right after the click.
  let port: SerialPortLike
  try {
    port = await serial.requestPort({ filters: [{ usbVendorId: BOARD_VENDOR[image.board] }] })
  } catch {
    throw new InstallError('CANCELLED', 'No port was selected.')
  }

  const files: { data: Uint8Array; address: number }[] = []
  const total = image.files.reduce((n, f) => n + f.size, 0)
  let done = 0
  for (const f of image.files) {
    onStage({ stage: 'download', done, total })
    const res = await fetch('/firmware/' + f.file, { cache: 'no-store' }).catch(() => null)
    if (!res?.ok) throw new InstallError('DOWNLOAD', 'The firmware could not be downloaded.')
    const data = new Uint8Array(await res.arrayBuffer())
    if (data.length !== f.size || (await sha256Hex(data)) !== f.sha256) {
      throw new InstallError('DOWNLOAD', 'The firmware does not match the published list. Nothing was written.')
    }
    // The app is the last file: only the build of this mode, signed with a release key.
    if (f === image.files[image.files.length - 1]) {
      const app = await inspectFirmware(data).catch(() => null)
      if (!app || app.project !== PROGRAMS[image.mode] || app.version !== image.version || signingKey(app.keys[0])?.test !== false) {
        throw new InstallError('DOWNLOAD', 'The firmware is not a BVCC release for this installation. Nothing was written.')
      }
    }
    files.push({ data, address: f.address })
    done += f.size
  }
  onStage({ stage: 'download', done: total, total })

  const { ESPLoader, Transport } = await import('esptool-js')
  const transport = new Transport(port as unknown as ConstructorParameters<typeof Transport>[0], false)
  const terminal = { clean() {}, writeLine: (s: string) => log(s), write: (s: string) => log(s) }
  const loader = new ESPLoader({ transport, baudrate: 460800, romBaudrate: 115200, terminal })
  try {
    onStage({ stage: 'connect' })
    try {
      await loader.main('default_reset')
    } catch (e) {
      log(String(e))
      throw new InstallError('NO_BOOTLOADER', 'The board did not answer in download mode.')
    }
    const chip = loader.chip.CHIP_NAME
    if (chip !== BOARD_CHIP[image.board]) {
      throw new InstallError('WRONG_CHIP', `This board has an ${chip}, not the ${BOARD_CHIP[image.board]} of the model chosen.`)
    }
    await checkChip(loader, image, log)
    onStage({ stage: 'checked', chip: await loader.chip.getChipDescription(loader) })

    await loader.writeFlash({
      fileArray: files,
      // The images are written as built: the bootloader's header is never changed (it is signed).
      flashMode: 'keep', flashFreq: 'keep', flashSize: 'keep',
      eraseAll: true,
      compress: true,
      reportProgress: (index, written, size) => {
        const before = files.slice(0, index).reduce((n, f) => n + f.data.length, 0)
        onStage({ stage: 'write', done: before + Math.min(written, size), total })
      },
      calculateMD5Hash: (data) => md5Hex(data),
    })
    onStage({ stage: 'reset' })
    await loader.after('hard_reset')
  } finally {
    await transport.disconnect().catch(() => {})
  }
}

/** Refuses a chip this image cannot run on: too old (2.8-inch board), or with security eFuses already burned. */
async function checkChip(loader: import('esptool-js').ESPLoader, image: InstallImage, log: (line: string) => void) {
  if (image.board === 'cyd28') {
    // ESP32: the ESP-IDF build needs revision 3; secure boot and flash encryption live in eFuse words 0 and 6.
    const esp32 = loader.chip as unknown as {
      getChipRevision(l: unknown): Promise<number>; readEfuse(l: unknown, o: number): Promise<number>
    }
    const rev = await esp32.getChipRevision(loader)
    if (rev < 3) throw new InstallError('OLD_CHIP', 'This ESP32 is older than revision 3: install the firmware with the Arduino IDE.')
    const word0 = await esp32.readEfuse(loader, 0)
    const word6 = await esp32.readEfuse(loader, 6)
    const cryptCnt = (word0 >>> 20) & 0x7f
    const secureBoot = ((word6 >>> 4) & 3) !== 0
    log(`eFuses: FLASH_CRYPT_CNT=${cryptCnt} secure boot=${secureBoot}`)
    if (secureBoot || popcount(cryptCnt) % 2 === 1) {
      throw new InstallError('SECURED', 'This board already has secure boot or flash encryption on: it can only be updated from the dashboard.')
    }
    if (image.mode === 'secure') {
      // The bootloader burns BLOCK1 (flash encryption key) and BLOCK2 (secure boot digest), 256 bits each: they
      // must be empty, readable (RD_DIS) and writable (WR_DIS), the counter at 0 and the coding scheme "none".
      const RD_DIS_BLOCKS = (1 << 16) | (1 << 17)
      const WR_DIS_NEEDED = (1 << 0) | (1 << 2) | (1 << 7) | (1 << 8)
      let used = (word0 & (RD_DIS_BLOCKS | WR_DIS_NEEDED)) !== 0 || cryptCnt !== 0 || (word6 & 3) !== 0
      for (let i = 14; i < 30; i++) used = (await esp32.readEfuse(loader, i)) !== 0 || used
      log(`eFuses: word 0=0x${(word0 >>> 0).toString(16)} word 6=0x${(word6 >>> 0).toString(16)} key blocks ${used ? 'used' : 'free'}`)
      if (used) throw new InstallError('KEYS_USED', 'This board already has eFuse keys burned: it cannot be secured with BVCC’s keys.')
    }
    return
  }
  const info = await loader.getSecurityInfo()
  log(`eFuses: flags=0x${info.flags.toString(16)} SPI_BOOT_CRYPT_CNT=${info.flashCryptCnt} key purposes=${info.keyPurposes.join(',')}`)
  if (info.parsedFlags.SECURE_BOOT_EN || popcount(info.flashCryptCnt) % 2 === 1) {
    throw new InstallError('SECURED', 'This board already has secure boot or flash encryption on: it can only be updated from the dashboard.')
  }
  // The ROM answers seven bytes: the purposes of BLOCK_KEY0 to BLOCK_KEY5, then one that is not a key (esptool
  // reads only the first six too). 0 is USER, the purpose of an unused key block.
  if (image.mode === 'secure' && info.keyPurposes.slice(0, 6).some((p) => p !== 0)) {
    throw new InstallError('KEYS_USED', 'This board already has eFuse keys burned: it cannot be secured with BVCC’s keys.')
  }
}

function popcount(n: number): number {
  let c = 0
  for (let v = n; v; v &= v - 1) c++
  return c
}
