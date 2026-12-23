'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { connectDevice, lastDeviceBoard, pollDeviceState, useDeviceBlind, useQuantumDevice, useWebSerialAvailable, type DeviceBoard, type DeviceIdentity } from '@/lib/quantum/device'
import { useQuantumWalletRecord, useSigningPrompt } from '@/lib/quantum/wallet'
import { quantumErrorText } from '@/lib/quantum/errors'
import { firmwareOffer, type FirmwareOffer } from '@/lib/quantum/firmware'
import QuantumFirmwareUpdate from './QuantumFirmwareUpdate'
import { useI18n } from '@/lib/i18n/I18nContext'

/** How often the card asks the device for its state. Asking does not delay its auto-lock. */
const POLL_MS = 5000
const LOCKED_STATES = new Set(['LOCKED', 'PIN_REQUIRED', 'PIN_EXHAUSTED', 'SETUP', 'STARTING', 'FAILED'])

type BoardState = 'off' | 'wrong' | 'locked' | 'on' | 'review'

/** Pictures of each board: unplugged, screen dark, logo on. */
const PICTURES: Record<DeviceBoard, { width: number; height: number; off: string; standby: string; on: string }> = {
  cyd28: { width: 1100, height: 558, off: '/quantum-device/board-off.webp', standby: '/quantum-device/board-standby.webp', on: '/quantum-device/board-logo.webp' },
  s335: { width: 1100, height: 721, off: '/quantum-device/s3-off.webp', standby: '/quantum-device/s3-standby.webp', on: '/quantum-device/s3-logo.webp' },
}

/**
 * The drawn board of the BVCC Quantum Wallet, beside the account: dark and unplugged until the
 * device that owns this wallet is connected, then lit. Shown only while the active wallet is a
 * quantum one. It never shows operation data: what is signed is read on the device's own screen.
 */
export default function QuantumBoardCard({ address }: { address?: string | null }) {
  const { t } = useI18n()
  const supported = useWebSerialAvailable()
  const device = useQuantumDevice()
  const blind = useDeviceBlind()
  const stored = useQuantumWalletRecord()
  const prompt = useSigningPrompt()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [polled, setPolled] = useState<{ device: DeviceIdentity; state: string } | null>(null)
  // A newer firmware for the connected board (public/firmware/manifest.json), the update panel, and the
  // version just installed (kept while the board restarts and the session is closed).
  const [offer, setOffer] = useState<{ device: DeviceIdentity; offer: FirmwareOffer } | null>(null)
  const [updating, setUpdating] = useState(false)
  const [installed, setInstalled] = useState<{ version: string; previous: string } | null>(null)
  // The board last connected on this browser (localStorage), for the picture before connecting;
  // the server render and the first client render agree on the 2.8" board.
  const lastBoard = useSyncExternalStore<DeviceBoard>(noSubscription, lastDeviceBoard, () => 'cyd28')

  const record = stored && address && stored.wallet.toLowerCase() === address.toLowerCase() ? stored : null
  const matches = !!device && !!record && device.keyHash.toLowerCase() === record.keyHash.toLowerCase()
  const signing = prompt !== null

  useEffect(() => {
    if (!matches || !device || signing) return
    let live = true
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      void pollDeviceState().then((state) => { if (live && state) setPolled({ device, state }) })
    }
    ask()
    const timer = window.setInterval(ask, POLL_MS)
    return () => { live = false; window.clearInterval(timer) }
  }, [matches, device, signing])

  useEffect(() => {
    if (!matches || !device) return
    let live = true
    void firmwareOffer(device).then((o) => { if (live && o) setOffer({ device, offer: o }) })
    return () => { live = false }
  }, [matches, device])
  const newer = offer && offer.device === device ? offer.offer : null

  if (!record) return null

  const deviceState = polled && polled.device === device ? polled.state : 'READY'
  const board: BoardState = !device ? 'off'
    : !matches ? 'wrong'
      : signing ? (prompt.stage === 'review' ? 'review' : 'on')
        : LOCKED_STATES.has(deviceState) ? 'locked' : 'on'

  const look = {
    off: { color: '#8892a4', border: 'rgba(255,255,255,0.07)', text: t('quantum.deviceNotConnected') },
    wrong: { color: '#fc8181', border: 'rgba(252,129,129,0.35)', text: t('quantum.wrongDevice') },
    locked: { color: '#D4AF37', border: 'rgba(212,175,55,0.2)', text: t('quantum.boardLocked') },
    on: { color: '#68d391', border: 'rgba(212,175,55,0.3)', text: t('quantum.deviceConnected') },
    review: { color: '#D4AF37', border: 'rgba(212,175,55,0.6)', text: t('quantum.boardReview') },
  }[board]

  const connect = async () => {
    setBusy(true)
    setError(null)
    setInstalled(null)
    try {
      await connectDevice(true)
    } catch (e) {
      setError(quantumErrorText(t, e))
    } finally {
      setBusy(false)
    }
  }

  const model: DeviceBoard = device?.board ?? lastBoard
  const pictures = PICTURES[model]
  const image = { width: pictures.width, height: pictures.height, sizes: '360px' }
  return (
    <div className="q-board" data-state={board} style={{ borderColor: look.border }}>
      <style>{CSS}</style>
      <div className="q-board-frame">
        <div className="q-board-stage" aria-hidden="true">
          <Image {...image} alt="" className="q-board-off" src={pictures.off} />
          <Image {...image} alt="" className="q-board-standby" src={pictures.standby} />
          <Image {...image} alt="" className="q-board-on" src={pictures.on} />
        </div>
      </div>
      <p role="status" style={{ margin: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px', fontSize: '12.5px', color: look.color, textAlign: 'center' }}>
        <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: look.color, flexShrink: 0 }} />
        {look.text}
      </p>
      {device && (
        <p style={{ margin: '4px 0 0', fontSize: '11.5px', color: '#8892a4', textAlign: 'center' }}>{t(`quantum.board.${device.board}`)}</p>
      )}
      {device && (
        <div className="q-board-firmware-row">
          {matches && !signing && !updating ? (
            <button onClick={() => setUpdating(true)} className="q-board-firmware" title={t('quantum.update.title')}>
              {t('quantum.firmware')} v{device.firmware}
            </button>
          ) : (
            <span className="q-board-firmware">{t('quantum.firmware')} v{device.firmware}</span>
          )}
          {matches && newer && !updating && !signing && (
            <button className="q-board-banner" onClick={() => setUpdating(true)}>
              {t('quantum.update.banner', { version: newer.version })}
            </button>
          )}
        </div>
      )}
      {matches && device && updating && (
        <QuantumFirmwareUpdate
          device={device}
          offer={newer}
          onInstalled={(done) => { setInstalled(done); setUpdating(false); setOffer(null) }}
          onClose={() => setUpdating(false)}
        />
      )}
      {installed && !device && (
        <p role="status" style={{ margin: '10px 0 0', fontSize: '12px', color: '#68d391', textAlign: 'center', lineHeight: 1.55 }}>
          {t('quantum.update.installed', installed)} {t('quantum.update.reconnect')}
        </p>
      )}
      {matches && blind && (
        <p role="status" style={{ margin: '8px 0 0', fontSize: '12px', color: '#f0a35a', textAlign: 'center', lineHeight: 1.5 }}>
          {t('quantum.boardBlind')}
        </p>
      )}
      {board === 'off' && supported && (
        <button onClick={connect} disabled={busy} className="q-board-connect">
          {busy ? t('quantum.connecting') : t('quantum.connectDevice')}
        </button>
      )}
      {board === 'off' && (error || !supported) && (
        <p style={{ margin: '10px 0 0', fontSize: '12px', color: '#fc8181', textAlign: 'center', lineHeight: 1.5 }}>
          {error ?? t('quantum.err.UNSUPPORTED')}
        </p>
      )}
    </div>
  )
}

const noSubscription = () => () => {}

const CSS = `
.q-board { margin-bottom:12px; padding:18px 18px 16px; background:#0d1117; border:1px solid; border-radius:8px; transition:border-color .6s ease; }
.q-board-frame { position:relative; width:100%; max-width:360px; margin:0 auto 12px; }
.q-board-stage { position:relative; width:100%; aspect-ratio:1100/558; }
.q-board-firmware-row { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:6px 12px; margin-top:4px; }
.q-board-banner { padding:5px 12px; border-radius:999px; cursor:pointer; white-space:nowrap;
  background:rgba(8,11,18,.82); border:1px solid #f5d76e; color:#f5d76e; font-size:11px; font-weight:700; letter-spacing:.03em;
  text-shadow:0 0 4px rgba(245,215,110,.9), 0 0 10px rgba(212,175,55,.7);
  box-shadow:0 0 6px rgba(245,215,110,.65), 0 0 16px rgba(212,175,55,.45), inset 0 0 6px rgba(212,175,55,.35);
  animation:qNeon 4s ease-in-out infinite; }
.q-board-banner:hover { animation-play-state:paused; background:rgba(8,11,18,.95); }
@keyframes qNeon {
  0%, 100% { opacity:1; text-shadow:0 0 4px rgba(245,215,110,.9), 0 0 10px rgba(212,175,55,.7);
    box-shadow:0 0 6px rgba(245,215,110,.65), 0 0 16px rgba(212,175,55,.45), inset 0 0 6px rgba(212,175,55,.35); }
  50% { opacity:.6; text-shadow:0 0 2px rgba(245,215,110,.4);
    box-shadow:0 0 2px rgba(245,215,110,.3), 0 0 4px rgba(212,175,55,.15), inset 0 0 2px rgba(212,175,55,.15); }
}
.q-board-firmware { background:none; border:none; padding:0; font-size:11px; color:#5a6478; cursor:pointer; }
span.q-board-firmware { cursor:default; }
button.q-board-firmware:hover { color:#D4AF37; }
.q-board-stage img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; opacity:0; transition:opacity .9s ease, filter .9s ease; }
.q-board-stage .q-board-off { opacity:1; filter:brightness(.62) saturate(.7); }
.q-board[data-state=wrong] .q-board-off { filter:brightness(.5) grayscale(.8); }
.q-board[data-state=locked] .q-board-standby { opacity:1; filter:brightness(.85); }
.q-board[data-state=on] .q-board-on, .q-board[data-state=review] .q-board-on { opacity:1; filter:drop-shadow(0 0 16px rgba(212,175,55,.28)); }
.q-board[data-state=review] .q-board-on { animation:qBoardPulse 1.6s ease-in-out infinite; }
@keyframes qBoardPulse { 50% { filter:drop-shadow(0 0 30px rgba(212,175,55,.75)); } }
.q-board-connect { display:block; width:100%; margin-top:12px; padding:10px; border:none; border-radius:8px; cursor:pointer;
  background:linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a); color:#1a1505; font-size:13px; font-weight:700; }
.q-board-connect:disabled { opacity:.6; cursor:wait; }
@media (max-width:900px) { .q-board { display:none; } }
@media (prefers-reduced-motion:reduce) { .q-board-stage img { transition:none; } .q-board[data-state=review] .q-board-on, .q-board-banner { animation:none; } }
`
