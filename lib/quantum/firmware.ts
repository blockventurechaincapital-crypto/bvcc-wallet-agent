'use client'
import { compareVersions, inspectFirmware, signingKey } from './update.js'
import type { DeviceBoard, DeviceIdentity, FirmwareImage } from './device'

/**
 * The latest signed firmware for each board and build (public/firmware/manifest.json, "updates"): what the
 * board card offers when the connected board runs an older version. A board with secure boot takes only the
 * "secure" build and one without it only the "open" one. The file is checked here against the manifest (size,
 * SHA-256, version) and must be signed with a BVCC release key; then the board checks it all by itself and
 * installs only images signed with a key it trusts.
 */
export type FirmwareBuild = 'open' | 'secure'
export type FirmwareOffer = { board: DeviceBoard; build: FirmwareBuild; version: string; from: string; file: string; size: number; sha256: string }

const MANIFEST = '/firmware/manifest.json'
const VERSION = /^\d+\.\d+\.\d+$/
let manifest: Promise<FirmwareOffer[]> | null = null

function loadManifest(): Promise<FirmwareOffer[]> {
  manifest ??= fetch(MANIFEST, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((m: { updates?: Record<string, Record<string, Partial<FirmwareOffer>>> } | null) => {
      const out: FirmwareOffer[] = []
      for (const [board, builds] of Object.entries(m?.updates ?? {})) {
        if (board !== 'cyd28' && board !== 's335') continue
        for (const [build, e] of Object.entries(builds ?? {})) {
          if ((build === 'open' || build === 'secure') && VERSION.test(e?.version ?? '') && VERSION.test(e?.from ?? '')
            && /^[\w.-]+\.bin$/.test(e?.file ?? '') && Number.isSafeInteger(e?.size) && /^[0-9a-f]{64}$/.test(e?.sha256 ?? '')) {
            out.push({ board, build, version: e.version!, from: e.from!, file: e.file!, size: e.size!, sha256: e.sha256! })
          }
        }
      }
      return out
    })
    .catch(() => { manifest = null; return [] })
  return manifest
}

/** The build a board runs, or null for a rehearsal board (virtual eFuses), which gets no offers. */
export function firmwareBuild(device: DeviceIdentity): FirmwareBuild | null {
  if (device.security === 'REHEARSAL') return null
  return device.secured ? 'secure' : 'open'
}

/** A firmware newer than the one `device` runs, that it can install, or null. `from` is the oldest version
 *  that takes it: an open board trusts only the key that signed the firmware it runs. */
export async function firmwareOffer(device: DeviceIdentity): Promise<FirmwareOffer | null> {
  const build = firmwareBuild(device)
  const offer = (await loadManifest()).find((o) => o.board === device.board && o.build === build)
  if (!offer) return null
  try {
    return compareVersions(offer.version, device.firmware) > 0 && compareVersions(device.firmware, offer.from) >= 0 ? offer : null
  } catch {
    return null
  }
}

/** Downloads the offered file and checks it against the manifest and BVCC's release keys. */
export async function downloadFirmware(offer: FirmwareOffer): Promise<{ bytes: Uint8Array; image: FirmwareImage }> {
  const response = await fetch('/firmware/' + offer.file, { cache: 'no-store' })
  if (!response.ok) throw Object.assign(new Error('download'), { code: 'UPDATE_DOWNLOAD' })
  const bytes = new Uint8Array(await response.arrayBuffer())
  const image = (await inspectFirmware(bytes)) as FirmwareImage
  if (bytes.length !== offer.size || image.sha256 !== offer.sha256 || image.version !== offer.version
    || signingKey(image.keys[0])?.test !== false) {
    throw Object.assign(new Error('mismatch'), { code: 'UPDATE_DOWNLOAD' })
  }
  return { bytes, image }
}
