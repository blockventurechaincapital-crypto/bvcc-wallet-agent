'use client'
import { useEffect, useState } from 'react'
import { connectDevice, isWebSerialAvailable, useQuantumDevice } from '@/lib/quantum/device'
import { useQuantumWalletRecord } from '@/lib/quantum/wallet'
import { quantumErrorText } from '@/lib/quantum/errors'
import { useI18n } from '@/lib/i18n/I18nContext'

/**
 * Top-bar status of the BVCC Quantum Wallet, shown only while the active wallet is one.
 * Reopens a port the user already granted without asking; otherwise offers to connect.
 * The device must be connected before signing: the browser lets a page ask for a serial
 * port only right after a click, which a signing flow several network calls later is not.
 */
export default function QuantumDeviceStatus({ walletAddress }: { walletAddress: string }) {
  const { t } = useI18n()
  const device = useQuantumDevice()
  const stored = useQuantumWalletRecord()
  const record = stored && walletAddress && stored.wallet.toLowerCase() === walletAddress.toLowerCase() ? stored : null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (record && isWebSerialAvailable()) connectDevice(false).catch(() => { /* the button stays */ })
  }, [record])

  if (!record) return null

  const matches = device && device.keyHash.toLowerCase() === record.keyHash.toLowerCase()
  const dot = (color: string) => (
    <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: color, flexShrink: 0 }} />
  )

  if (device) {
    return (
      <span
        title={matches ? `${t('quantum.fingerprint')}: ${device.fingerprint}` : t('quantum.wrongDevice')}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px',
          color: matches ? '#68d391' : '#fc8181', whiteSpace: 'nowrap',
        }}
      >
        {dot(matches ? '#68d391' : '#fc8181')}
        <span data-connect-label>{matches ? t('quantum.deviceConnected') : t('quantum.wrongDevice')}</span>
      </span>
    )
  }

  return (
    <button
      onClick={async () => {
        setBusy(true)
        setError(null)
        try {
          await connectDevice(true)
        } catch (e) {
          setError(quantumErrorText(t, e))
        } finally {
          setBusy(false)
        }
      }}
      disabled={busy}
      title={error ?? t('quantum.deviceNotConnected')}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 10px',
        background: 'rgba(212,175,55,0.08)', border: '1px solid rgba(212,175,55,0.3)', borderRadius: '6px',
        color: error ? '#fc8181' : '#D4AF37', fontSize: '12px', cursor: busy ? 'wait' : 'pointer', whiteSpace: 'nowrap',
      }}
    >
      {dot(error ? '#fc8181' : '#D4AF37')}
      <span data-connect-label>{busy ? t('quantum.connecting') : t('quantum.connectDevice')}</span>
    </button>
  )
}
