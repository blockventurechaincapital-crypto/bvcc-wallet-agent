'use client'
import { useSigningPrompt, type DeviceScreen } from '@/lib/quantum/wallet'
import { useQuantumDevice } from '@/lib/quantum/device'
import { compareVersions } from '@/lib/quantum/update.js'
import { useI18n } from '@/lib/i18n/I18nContext'

const C = {
  gold: '#D4AF37',
  text: '#f0f4f8',
  muted: '#8892a4',
  subtle: '#4a5568',
  card: '#0d1117',
  border: 'rgba(255,255,255,0.08)',
  warn: '#f0a35a',
  label: '#7d8799',
  contact: '#7cc4ff',
  self: '#68d391',
}

type Row = DeviceScreen['rows'][number]

/**
 * One row as the device draws it (firmware drawRow): a warning all orange; the dApp's own text (tone 3)
 * all white; a label row (ending in ':') grey; otherwise the label, up to the first ": ", grey and the
 * value white, light blue for a contact (tone 1) or green for what reaches this wallet (tone 2).
 */
function RowText({ row }: { row: Row }) {
  if (row.warn) return <span style={{ color: C.warn }}>! {row.text}</span>
  if (row.tone === 3) return <span style={{ color: C.text }}>{row.text}</span>
  if (row.text.endsWith(':')) return <span style={{ color: C.label }}>{row.text}</span>
  const value = row.tone === 1 ? C.contact : row.tone === 2 ? C.self : C.text
  const at = row.text.indexOf(': ')
  if (at < 0) return <span style={{ color: value }}>{row.text}</span>
  return (
    <>
      <span style={{ color: C.label }}>{row.text.slice(0, at + 1)}</span>
      <span style={{ color: value }}>{row.text.slice(at + 1)}</span>
    </>
  )
}

/**
 * While the BVCC Quantum Wallet reviews a request, the same screens it draws, row for row
 * (lib/quantum/eth.js builds both). The device's screen is the one that counts: this copy is
 * there so the user knows what to expect, and notices if the device shows anything else.
 * Text only, never HTML: the rows hold addresses and amounts from the operation.
 */
export default function QuantumSignPrompt() {
  const prompt = useSigningPrompt()
  const { t } = useI18n()
  const device = useQuantumDevice()
  if (!prompt) return null

  const title = prompt.kind === 'bind' ? t('quantum.promptBind')
    : prompt.kind === 'msg' ? t('quantum.promptMsg')
    : prompt.kind === 'typed' ? t('quantum.promptTyped')
    : prompt.kind === 'contact' ? t('quantum.promptContact')
    : t('quantum.promptUop')
  const body = prompt.stage === 'preparing' ? t('quantum.promptPreparing')
    : prompt.stage === 'verifying' ? t('quantum.promptVerifying')
    : prompt.kind === 'bind' ? t('quantum.promptReviewBind')
    : prompt.kind === 'contact' ? t('quantum.promptReviewContact')
    : t('quantum.promptReview', { n: prompt.screens.length })
  const hasWarnings = prompt.screens.some((s) => s.rows.some((r) => r.warn))
  // These screens are firmware 1.4.9's. Before it, a board shows the BVCC fee a router pays as an app fee.
  const oldFeeText = !!device && compareVersions(device.firmware, '1.4.9') < 0
    && prompt.screens.some((s) => s.rows.some((r) => r.text.startsWith('BVCC fee:')))

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(3,5,10,0.78)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
      }}
    >
      <div style={{
        width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto',
        background: C.card, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '22px',
      }}>
        <div style={{ fontSize: '11px', color: C.gold, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '6px' }}>
          {t('quantum.name')}
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: '17px', fontWeight: 600, color: C.text }}>{title}</h2>
        <p style={{ margin: '0 0 16px', fontSize: '13px', color: C.muted, lineHeight: 1.6 }}>{body}</p>
        {prompt.stage !== 'preparing' && prompt.screens.map((s) => <Screen key={s.title} screen={s} />)}
        {hasWarnings && prompt.stage === 'review' && (
          <p style={{ margin: '4px 0 0', fontSize: '12px', color: C.warn }}>{t('quantum.promptWarnLegend')}</p>
        )}
        {oldFeeText && prompt.stage === 'review' && (
          <p style={{ margin: '4px 0 0', fontSize: '12px', color: C.warn }}>{t('quantum.promptOldFirmwareFee', { version: device.firmware })}</p>
        )}
      </div>
    </div>
  )
}

function Screen({ screen }: { screen: DeviceScreen }) {
  return (
    <div style={{ marginBottom: '12px', border: `1px solid ${C.border}`, borderRadius: '8px', overflow: 'hidden' }}>
      <div style={{ padding: '7px 12px', background: 'rgba(212,175,55,0.08)', color: C.gold, fontSize: '12px', fontWeight: 600 }}>
        {screen.title}
      </div>
      <div style={{ padding: '8px 12px', fontFamily: 'monospace', fontSize: '12px', lineHeight: 1.55 }}>
        {screen.rows.map((r, i) => (
          <div key={i} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', minHeight: '1.55em' }}>
            <RowText row={r} />
          </div>
        ))}
      </div>
    </div>
  )
}
