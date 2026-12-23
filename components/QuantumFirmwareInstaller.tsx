'use client'
import { useEffect, useState } from 'react'
import Image from 'next/image'
import type { DeviceBoard } from '@/lib/quantum/device'
import { InstallError, installFirmware, installImages, type InstallImage, type InstallMode, type InstallStage } from '@/lib/quantum/installer'
import { useI18n } from '@/lib/i18n/I18nContext'

const C = {
  text: '#e2e8f0', muted: '#8892a4', subtle: '#5a6478', gold: '#D4AF37', error: '#fc8181', warn: '#f0a35a', ok: '#68d391',
  box: '#080b12', border: 'rgba(255,255,255,0.07)', goldBorder: 'rgba(212,175,55,0.35)',
}
const PICTURE: Record<DeviceBoard, { src: string; w: number; h: number }> = {
  cyd28: { src: '/quantum-device/board-logo.webp', w: 1100, h: 558 },
  s335: { src: '/quantum-device/s3-logo.webp', w: 1100, h: 721 },
}

/**
 * The first installation of the firmware, from the dashboard: choose the board and the mode, put the board
 * in download mode, confirm that its flash is erased, and write the published, checked image.
 */
export default function QuantumFirmwareInstaller({ onClose, onInstalled }: { onClose: () => void; onInstalled: () => void }) {
  const { t } = useI18n()
  const [images, setImages] = useState<InstallImage[] | null>(null)
  const [board, setBoard] = useState<DeviceBoard | null>(null)
  const [mode, setMode] = useState<InstallMode | null>(null)
  const [erase, setErase] = useState(false)
  const [typed, setTyped] = useState('')
  const [stage, setStage] = useState<InstallStage | null>(null)
  const [done, setDone] = useState<InstallImage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])

  useEffect(() => {
    let live = true
    void installImages().then((list) => { if (live) setImages(list) })
    return () => { live = false }
  }, [])

  const image = images?.find((i) => i.board === board && i.mode === mode) ?? null
  const busy = stage !== null
  const ready = !!image && erase && (mode !== 'secure' || typed === 'INSTALAR' || typed === 'INSTALL')

  const install = async () => {
    if (!image) return
    setError(null)
    setLog([])
    setStage({ stage: 'connect' })
    try {
      await installFirmware(image, setStage, (line) => setLog((l) => [...l.slice(-200), line]))
      setDone(image)
    } catch (e) {
      const code = e instanceof InstallError ? e.code : 'FAILED'
      const text = t(`quantum.install.err.${code}`)
      setError(text !== `quantum.install.err.${code}` ? text : (e instanceof Error ? e.message : String(e)))
    } finally {
      setStage(null)
    }
  }

  if (done) {
    return (
      <Box>
        <p role="status" style={{ margin: '0 0 10px', fontSize: '13px', color: C.ok, lineHeight: 1.6 }}>
          {t('quantum.install.done', { version: done.version })}
        </p>
        <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: C.muted, lineHeight: 1.6 }}>
          {t(done.mode === 'secure' ? (done.board === 's335' ? 'quantum.install.nextSecure' : 'quantum.install.nextSecure28') : done.board === 's335' ? 'quantum.install.nextS3' : 'quantum.install.next')}
        </p>
        <button onClick={onInstalled} style={button(true, false)}>{t('quantum.install.toConnect')}</button>
      </Box>
    )
  }

  const pct = stage && (stage.stage === 'download' || stage.stage === 'write') && stage.total ? Math.round((100 * stage.done) / stage.total) : null
  return (
    <Box>
      <div style={{ fontSize: '11px', color: C.subtle, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '10px' }}>{t('quantum.install.title')}</div>
      <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: C.muted, lineHeight: 1.6 }}>{t('quantum.install.intro')}</p>

      {/* 1. The board */}
      <Step n={1} label={t('quantum.install.chooseBoard')} />
      <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
        {(['cyd28', 's335'] as const).map((b) => (
          <button key={b} disabled={busy} onClick={() => { setBoard(b); setMode(null); setErase(false); setTyped('') }} style={choice(board === b, busy)}>
            <Image src={PICTURE[b].src} alt="" width={PICTURE[b].w} height={PICTURE[b].h} sizes="160px" style={{ width: '100%', height: 'auto', marginBottom: '6px' }} />
            <span style={{ fontSize: '11.5px', color: C.text }}>{t(`quantum.board.${b}`)}</span>
          </button>
        ))}
      </div>

      {/* 2. The mode */}
      {board && (
        <>
          <Step n={2} label={t('quantum.install.chooseMode')} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
            {(['open', 'secure'] as const).map((m) => {
              const available = !!images?.some((i) => i.board === board && i.mode === m)
              return (
                <button key={m} disabled={busy || !available} onClick={() => { setMode(m); setErase(false); setTyped('') }} style={{ ...choice(mode === m, busy || !available), textAlign: 'left', alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: m === 'secure' ? C.gold : C.text }}>{t(`quantum.install.mode.${m}`)}</span>
                  <span style={{ fontSize: '11.5px', color: C.muted, lineHeight: 1.5, marginTop: '3px' }}>
                    {available ? t(`quantum.install.mode.${m}Desc`) : t('quantum.install.mode.unavailable')}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}

      {/* 3. Download mode, erase, install */}
      {image && (
        <>
          <Step n={3} label={t('quantum.install.prepare')} />
          <p style={{ margin: '0 0 10px', fontSize: '12.5px', color: C.text, lineHeight: 1.6 }}>
            {t(board === 's335' ? 'quantum.install.downloadS3' : 'quantum.install.download28')}
          </p>
          <p style={{ margin: '0 0 10px', fontSize: '11.5px', color: C.muted, lineHeight: 1.5 }}>{t('quantum.install.version', { version: image.version })}</p>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginBottom: '10px', fontSize: '12px', color: C.text, lineHeight: 1.5, cursor: busy ? 'default' : 'pointer' }}>
            <input type="checkbox" checked={erase} disabled={busy} onChange={(e) => setErase(e.target.checked)} style={{ marginTop: '3px' }} />
            {t('quantum.install.erase')}
          </label>
          {mode === 'secure' && (
            <div style={{ marginBottom: '10px' }}>
              <p style={{ margin: '0 0 6px', fontSize: '12px', color: C.warn, lineHeight: 1.6 }}>{t('quantum.install.secureWarn')}</p>
              <input value={typed} disabled={busy} onChange={(e) => setTyped(e.target.value.trim().toUpperCase())} placeholder={t('quantum.install.typeInstall')}
                style={{ width: '100%', padding: '8px 10px', background: C.box, border: `1px solid ${C.goldBorder}`, borderRadius: '7px', color: C.text, fontSize: '13px' }} />
            </div>
          )}
          {stage && (
            <div role="status" style={{ marginBottom: '10px' }}>
              {pct !== null && (
                <div style={{ height: '6px', background: C.box, borderRadius: '3px', overflow: 'hidden', marginBottom: '6px' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: C.gold, transition: 'width .2s' }} />
                </div>
              )}
              <span style={{ fontSize: '12px', color: C.muted }}>
                {stage.stage === 'checked' ? t('quantum.install.stage.checked', { chip: stage.chip }) : t(`quantum.install.stage.${stage.stage}`, { pct: pct ?? 0 })}
              </span>
            </div>
          )}
          {error && <p role="alert" style={{ margin: '0 0 10px', fontSize: '12px', color: C.error, lineHeight: 1.5 }}>{error}</p>}
          <button onClick={() => { void install() }} disabled={!ready || busy} style={button(true, !ready || busy)}>
            {busy ? t('quantum.install.installing') : t('quantum.install.install')}
          </button>
        </>
      )}

      {log.length > 0 && (
        <details style={{ marginTop: '10px' }}>
          <summary style={{ fontSize: '11.5px', color: C.subtle, cursor: 'pointer' }}>{t('quantum.install.details')}</summary>
          <pre style={{ margin: '6px 0 0', padding: '8px', maxHeight: '180px', overflow: 'auto', background: C.box, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '10.5px', color: C.muted, whiteSpace: 'pre-wrap' }}>
            {log.join('\n')}
          </pre>
        </details>
      )}
      {!busy && <button onClick={onClose} style={{ marginTop: '10px', background: 'none', border: 'none', padding: 0, color: C.subtle, fontSize: '12px', cursor: 'pointer' }}>{t('quantum.install.close')}</button>}
    </Box>
  )
}

function Box({ children }: { children: React.ReactNode }) {
  return <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: `1px solid ${C.border}` }}>{children}</div>
}

function Step({ n, label }: { n: number; label: string }) {
  return <div style={{ fontSize: '12px', color: C.gold, fontWeight: 600, marginBottom: '8px' }}>{n} · {label}</div>
}

function choice(active: boolean, disabled: boolean): React.CSSProperties {
  return {
    flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '10px', borderRadius: '9px', cursor: disabled ? 'not-allowed' : 'pointer',
    background: active ? 'rgba(212,175,55,0.08)' : C.box, border: `1px solid ${active ? C.gold : C.border}`, opacity: disabled && !active ? 0.5 : 1,
  }
}

function button(primary: boolean, disabled: boolean): React.CSSProperties {
  return {
    width: '100%', padding: '11px', borderRadius: '9px', fontSize: '13px', fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
    ...(primary ? { border: 'none', background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', color: '#1a1505' } : { border: `1px solid ${C.goldBorder}`, background: 'transparent', color: C.gold }),
  }
}
