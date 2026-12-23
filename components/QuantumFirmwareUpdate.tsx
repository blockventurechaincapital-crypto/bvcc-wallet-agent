'use client'
import { useEffect, useRef, useState } from 'react'
import { firmwareImageProblem, updateDeviceFirmware, type DeviceIdentity, type FirmwareImage, type FirmwareUpdateStage } from '@/lib/quantum/device'
import { downloadFirmware, type FirmwareOffer } from '@/lib/quantum/firmware'
import { inspectFirmware, signingKey, updateRows } from '@/lib/quantum/update.js'
import { quantumErrorText } from '@/lib/quantum/errors'
import { useI18n } from '@/lib/i18n/I18nContext'

type Row = { text: string; warn: boolean }
type Loaded = { bytes: Uint8Array; image: FirmwareImage; rows: Row[] }

const C = {
  text: '#e2e8f0', muted: '#8892a4', subtle: '#5a6478', gold: '#D4AF37', error: '#fc8181', warn: '#f0a35a',
  box: '#080b12', border: 'rgba(255,255,255,0.07)',
}

/**
 * Firmware update of the connected board (firmware 1.4.0, ESP-IDF build), inside its card on the dashboard:
 * the offered version (public/firmware/manifest.json) or a file the user picks. It shows what the board will
 * show, then sends it; the board checks everything again and installs it only after HOLD INSTALL and its PIN.
 */
export default function QuantumFirmwareUpdate({ device, offer, onInstalled, onClose }: {
  device: DeviceIdentity
  offer: FirmwareOffer | null
  onInstalled: (installed: { version: string; previous: string }) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  // The panel opens on an offered version: it is downloaded right away.
  const [loading, setLoading] = useState(() => !!offer && device.updates)
  const [stage, setStage] = useState<FirmwareUpdateStage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = loading || stage !== null

  const accept = (bytes: Uint8Array, image: FirmwareImage) => {
    const problem = firmwareImageProblem(device, image)
    if (problem) throw Object.assign(new Error(problem), { code: problem })
    const rows = updateRows({ version: image.version, running: device.firmware, size: image.size, sha256: image.sha256, key: image.keys[0] }) as Row[]
    setLoaded({ bytes, image, rows })
  }

  // The offered version: downloaded and checked against the manifest as soon as the panel opens.
  useEffect(() => {
    if (!offer || !device.updates) return
    let live = true
    downloadFirmware(offer)
      .then(({ bytes, image }) => { if (live) accept(bytes, image) })
      .catch((e) => { if (live) setError(quantumErrorText(t, e)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer, device])

  const choose = async (picked: File | undefined) => {
    if (!picked) return
    setError(null)
    setLoaded(null)
    setLoading(true)
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer())
      accept(bytes, (await inspectFirmware(bytes)) as FirmwareImage)
    } catch (e) {
      setError(quantumErrorText(t, e))
    } finally {
      setLoading(false)
      if (input.current) input.current.value = ''
    }
  }

  const send = async () => {
    if (!loaded) return
    setError(null)
    setStage({ stage: 'sending', sent: 0, total: loaded.bytes.length })
    try {
      const version = await updateDeviceFirmware(loaded.bytes, loaded.image, setStage)
      onInstalled({ version, previous: device.firmware })
    } catch (e) {
      setError(quantumErrorText(t, e))
    } finally {
      setStage(null)
    }
  }

  if (!device.updates) {
    return (
      <Panel>
        <p style={{ margin: 0, fontSize: '12px', color: C.muted, lineHeight: 1.6 }}>{t('quantum.update.unsupported')}</p>
        <Close onClick={onClose} label={t('quantum.update.close')} />
      </Panel>
    )
  }

  const key = loaded ? signingKey(loaded.image.keys[0]) : null
  return (
    <Panel>
      <input ref={input} type="file" accept=".bin,application/octet-stream" hidden onChange={(e) => { void choose(e.target.files?.[0]) }} />
      {device.outdated && <p style={{ margin: '0 0 10px', fontSize: '12px', color: C.warn, lineHeight: 1.6 }}>{t('quantum.update.outdated')}</p>}
      {loading && <p role="status" style={{ margin: '0 0 10px', fontSize: '12px', color: C.muted }}>{t('quantum.update.reading')}</p>}
      {!loaded && !loading && !offer && <p style={{ margin: '0 0 10px', fontSize: '12px', color: C.muted, lineHeight: 1.6 }}>{t('quantum.update.intro')}</p>}

      {loaded && (
        <>
          <Item label={t('quantum.update.version')} value={`v${device.firmware} → v${loaded.image.version}`} />
          <Item label={t('quantum.update.sha256')} value={<span style={{ fontFamily: 'monospace', fontSize: '11px' }}>{loaded.image.sha256.slice(0, 32)}<br />{loaded.image.sha256.slice(32)}</span>} />
          <Item label={t('quantum.update.key')} value={key ? key.name : t('quantum.update.keyUnknown')} />
          {key?.test && <p style={{ margin: '0 0 8px', fontSize: '11.5px', color: C.warn, lineHeight: 1.5 }}>{t('quantum.update.testKey')}</p>}
          <div style={{ fontSize: '10.5px', color: C.subtle, margin: '2px 0 4px' }}>{t('quantum.update.preview')}</div>
          <pre style={{ margin: '0 0 10px', padding: '8px 10px', background: C.box, border: `1px solid ${C.border}`, borderRadius: '7px', fontSize: '10.5px', lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            <span style={{ color: C.gold }}>UPDATE FIRMWARE</span>{'\n'}
            {loaded.rows.map((r, i) => <span key={i} style={{ color: r.warn ? C.warn : C.text }}>{r.text}{'\n'}</span>)}
          </pre>
        </>
      )}

      {stage?.stage === 'sending' && (
        <div role="status" style={{ marginBottom: '10px' }}>
          <div style={{ height: '6px', background: C.box, borderRadius: '3px', overflow: 'hidden', marginBottom: '6px' }}>
            <div style={{ width: `${Math.round((100 * stage.sent) / stage.total)}%`, height: '100%', background: C.gold, transition: 'width .2s' }} />
          </div>
          <span style={{ fontSize: '12px', color: C.muted }}>
            {t('quantum.update.sending', { sent: Math.round(stage.sent / 1024), total: Math.round(stage.total / 1024) })}
          </span>
        </div>
      )}
      {(stage?.stage === 'review' || stage?.stage === 'hold') && (
        <p role="status" style={{ margin: '0 0 10px', fontSize: '12.5px', color: C.gold, lineHeight: 1.6 }}>
          {t(stage.stage === 'hold' ? 'quantum.update.hold' : 'quantum.update.review')}
        </p>
      )}
      {error && <p role="alert" style={{ margin: '0 0 10px', fontSize: '12px', color: C.error, lineHeight: 1.5 }}>{error}</p>}

      {loaded && (
        <button onClick={() => { void send() }} disabled={busy} style={button(true, busy)}>{t('quantum.update.send')}</button>
      )}
      {!busy && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px' }}>
          <button onClick={() => input.current?.click()} style={link}>{t('quantum.update.fromFile')}</button>
          <button onClick={onClose} style={link}>{t('quantum.update.close')}</button>
        </div>
      )}
    </Panel>
  )
}

const link: React.CSSProperties = { background: 'none', border: 'none', padding: 0, color: C.subtle, fontSize: '11.5px', cursor: 'pointer' }

function button(primary: boolean, disabled: boolean): React.CSSProperties {
  return {
    width: '100%', padding: '10px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    ...(primary
      ? { border: 'none', background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', color: '#1a1505' }
      : { border: '1px solid rgba(212,175,55,0.35)', background: 'transparent', color: C.gold }),
  }
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: `1px solid ${C.border}`, textAlign: 'left' }}>{children}</div>
}

function Close({ onClick, label }: { onClick: () => void; label: string }) {
  return <button onClick={onClick} style={{ ...link, marginTop: '8px' }}>{label}</button>
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ marginBottom: '7px' }}>
      <div style={{ fontSize: '10.5px', color: C.subtle, marginBottom: '2px' }}>{label}</div>
      <div style={{ fontSize: '12.5px', color: C.text }}>{value}</div>
    </div>
  )
}
