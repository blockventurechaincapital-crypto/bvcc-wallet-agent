'use client'
import { useAccountStatus } from '@/lib/useAccountStatus'
import { useNetwork } from '@/lib/NetworkContext'
import { useI18n } from '@/lib/i18n/I18nContext'
import DeployOnNetwork from '@/components/DeployOnNetwork'
import { useRouter } from 'next/navigation'
import { quantumWalletFor } from '@/lib/quantum/wallet'

function Item({ label, value, accent }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
      <span style={{ fontSize: '10px', color: '#4a5568', letterSpacing: '0.07em', textTransform: 'uppercase' }}>{label}</span>
      <span style={{
        fontSize: '13px', fontWeight: 500,
        color: accent ? '#D4AF37' : '#f0f4f8',
        fontFamily: 'IBM Plex Mono, monospace',
      }}>{value}</span>
    </div>
  )
}

export default function AccountStatusCard({ address }: { address: string }) {
  const { network } = useNetwork()
  const { t } = useI18n()
  const { data, isLoading } = useAccountStatus(address || null, network)
  const router = useRouter()

  if (!address) return null

  const deployed = data?.deployed ?? false
  // A BVCC Quantum Wallet is created on another network from its device, on /quantum, and
  // only where that network lists the same factory and logic (else the address would differ).
  const quantum = data?.walletType === 2 ? quantumWalletFor(address) : null
  const quantumHere = !!quantum && network.quantumGenerations.some((g) =>
    g.factory.toLowerCase() === quantum.factory.toLowerCase()
    && g.implementation.toLowerCase() === quantum.implementation.toLowerCase())

  return (
    <div className="fade-in" style={{
      backgroundColor: '#0d1117',
      border: '1px solid rgba(255,255,255,0.07)',
      borderRadius: '8px',
      padding: '16px 20px',
      marginBottom: '12px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
        <p style={{ margin: 0, fontSize: '13px', fontWeight: 500, color: '#8892a4' }}>{t('dashboard.accountTitle')}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: deployed ? '#48bb78' : '#D4AF37', flexShrink: 0 }} />
          <span style={{ fontSize: '11px', fontWeight: 500, color: deployed ? '#48bb78' : '#D4AF37' }}>
            {isLoading ? '…' : deployed ? t('dashboard.statusActive') : t('dashboard.statusPending')}
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px 16px' }}>
        <Item label={t('dashboard.accountType')} value={isLoading ? '…' : data?.walletType === 1 ? t('dashboard.typeAgent') : data?.walletType === 2 ? t('quantum.typeQuantum') : t('dashboard.typeSmart')} accent={data?.walletType === 1 || data?.walletType === 2} />
        <Item label={t('dashboard.accountOps')} value={isLoading ? '…' : String(data?.nonce ?? 0)} />
        <Item label={t('dashboard.accountGuardians')} value={isLoading ? '…' : data?.walletType === 2 ? '—' : `${data?.guardianCount ?? 0} / 3`} />
      </div>

      {!isLoading && !deployed && data?.walletType === 2 && (
        <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <p style={{ margin: 0, fontSize: '12px', color: '#8892a4', lineHeight: 1.5, flex: '1 1 240px' }}>
            {quantumHere
              ? t('quantum.createHere', { network: network.name })
              : t('quantum.notDeployed', { network: network.name })}
          </p>
          {quantumHere && (
            <button
              onClick={() => router.push(`/quantum?wallet=${address}`)}
              style={{
                padding: '8px 14px', fontSize: '12px', fontWeight: 600, color: '#06080f',
                background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', border: 'none',
                borderRadius: '6px', cursor: 'pointer', boxShadow: '0 0 14px rgba(212,175,55,0.25)',
              }}
            >
              {t('quantum.createHereBtn')}
            </button>
          )}
        </div>
      )}

      {!isLoading && !deployed && data?.walletType !== 2 && network.contracts.factory && (
        <div style={{ marginTop: '14px' }}>
          <DeployOnNetwork address={address} />
        </div>
      )}
    </div>
  )
}
