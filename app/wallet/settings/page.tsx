'use client'
import { useState, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createPublicClient, type Address } from 'viem'
import { readGuardians, readRecoveryActive } from '@/lib/walletGeneration'
import { BVCC_WALLET_ABI } from '@/lib/abis'
import { useWalletAddress } from '@/lib/useWalletAddress'
import { useNetwork } from '@/lib/NetworkContext'
import { useWalletIdentity } from '@/lib/useWalletIdentity'
import { useWalletType } from '@/lib/useWalletType'
import { feeNumerator, feeRateLabel } from '@/lib/fees'
import { useI18n } from '@/lib/i18n/I18nContext'
import { getAtomicBatchEnabled, setAtomicBatchEnabled, getMaxGasOverride, setMaxGasOverride, getUseBundler, setUseBundler } from '@/lib/wcCalls'
import GuardianSetup from '@/components/GuardianSetup'
import NetworkLogo from '@/components/NetworkLogo'
import { useActiveNetworks, explorerAddressUrl } from '@/lib/useActiveNetworks'
import { rpcTransport } from '@/lib/rpc'
import { forgetQuantumWallet, quantumWalletFor } from '@/lib/quantum/wallet'

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'

const COLORS = {
  bg: '#06080f',
  card: '#0d1117',
  border: 'rgba(255,255,255,0.07)',
  gold: '#D4AF37',
  textPrimary: '#f0f4f8',
  textSecondary: '#8892a4',
  textSubtle: '#4a5568',
}

function IconBack() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12H5M12 5l-7 7 7 7" />
    </svg>
  )
}

function IconCopy() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function IconCheck() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function IconExternal() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  )
}

function Spinner() {
  return (
    <span style={{
      display: 'inline-block',
      width: '14px',
      height: '14px',
      border: '2px solid rgba(255,255,255,0.08)',
      borderTopColor: COLORS.textSubtle,
      borderRadius: '50%',
      animation: 'spin 0.7s linear infinite',
      flexShrink: 0,
    }} />
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p style={{
      margin: '0 0 12px',
      fontSize: '10px',
      fontWeight: '600',
      color: COLORS.textSubtle,
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
    }}>
      {children}
    </p>
  )
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{
      backgroundColor: COLORS.card,
      border: `1px solid ${COLORS.border}`,
      borderRadius: '8px',
      overflow: 'hidden',
      ...style,
    }}>
      {children}
    </div>
  )
}

function Row({ children, last }: { children: React.ReactNode; last?: boolean }) {
  return (
    <div style={{
      padding: '14px 20px',
      borderBottom: last ? 'none' : `1px solid rgba(255,255,255,0.04)`,
    }}>
      {children}
    </div>
  )
}

function AddressRow({
  label,
  address,
  explorerUrl,
  explorerName,
  copyLabel,
  notAvailableLabel,
}: {
  label?: string
  address: string | null
  explorerUrl?: string
  explorerName: string
  copyLabel: string
  notAvailableLabel: string
}) {
  const [copied, setCopied] = useState(false)

  const copy = () => {
    if (!address) return
    navigator.clipboard.writeText(address)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const short = address
    ? `${address.slice(0, 8)}...${address.slice(-6)}`
    : notAvailableLabel

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
      <div style={{ minWidth: 0 }}>
        {label && (
          <p style={{ margin: '0 0 2px', fontSize: '11px', color: COLORS.textSubtle }}>{label}</p>
        )}
        <span style={{
          fontSize: '12px',
          fontFamily: 'IBM Plex Mono, monospace',
          color: address ? COLORS.textSecondary : COLORS.textSubtle,
          letterSpacing: '-0.01em',
        }}>
          {short}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
        {address && (
          <>
            <button
              onClick={copy}
              title={copyLabel}
              style={{
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: '4px 8px',
                background: copied ? 'rgba(56,161,105,0.08)' : 'rgba(255,255,255,0.04)',
                border: copied ? '1px solid rgba(56,161,105,0.2)' : `1px solid ${COLORS.border}`,
                borderRadius: '4px',
                color: copied ? '#68d391' : COLORS.textSubtle,
                fontSize: '11px',
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              {copied ? <IconCheck /> : <IconCopy />}
              {copied ? '✓' : copyLabel}
            </button>
            {explorerUrl && (
              <a
                href={explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={explorerName}
                style={{
                  display: 'flex', alignItems: 'center', gap: '3px',
                  padding: '4px 8px',
                  background: 'rgba(255,255,255,0.04)',
                  border: `1px solid ${COLORS.border}`,
                  borderRadius: '4px',
                  color: COLORS.textSubtle,
                  fontSize: '11px',
                  cursor: 'pointer',
                  textDecoration: 'none',
                  transition: 'color 0.15s',
                }}
                onMouseEnter={e => (e.currentTarget.style.color = COLORS.textSecondary)}
                onMouseLeave={e => (e.currentTarget.style.color = COLORS.textSubtle)}
              >
                <IconExternal />
                {explorerName}
              </a>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Deploy date, in the reader's locale. Day precision is enough — nobody needs the minute. */
function formatDate(unixSeconds: number, lang: string): string {
  return new Date(unixSeconds * 1000).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
}

export default function SettingsPage() {
  const router = useRouter()
  const { network } = useNetwork()
  const { address: walletAddress, credentialId, isLoaded } = useWalletAddress()
  const activeNetworks = useActiveNetworks(walletAddress)
  const { t, lang } = useI18n()

  const identity = useWalletIdentity(walletAddress)
  const { walletType: walletTypeValue } = useWalletType()

  const publicClient = useMemo(
    () => createPublicClient({ chain: network.viemChain, transport: rpcTransport(network) }),
    [network.chainId] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const [guardians, setGuardians] = useState<(string | null)[]>([null, null, null])
  const [loadingChain, setLoadingChain] = useState(false)
  const [chainError, setChainError] = useState(false)
  const [atomicEnabled, setAtomicEnabled] = useState(false)
  const [bundlerEnabled, setBundlerEnabled] = useState(true)
  const [maxGas, setMaxGas] = useState('')
  const [reloadGuardians, setReloadGuardians] = useState(0)
  // El contrato rechaza `setGuardians` con una recuperación en marcha
  // (`require(!recoveryInProgress)`), así que se pregunta antes de ofrecer el
  // botón: enseñar el error después de la firma cuesta un prompt de passkey.
  // `null` = no se pudo leer, que no es lo mismo que "no hay ninguna": con la
  // duda no se ofrece rotar, pero tampoco se le dice al usuario que hay una
  // recuperación en marcha cuando lo que falló fue el RPC.
  const [recoveryInProgress, setRecoveryInProgress] = useState<boolean | null>(null)
  const [rotatingGuardians, setRotatingGuardians] = useState(false)

  // Every slot readable and empty — the wallet is deployed but its recovery was never
  // registered. A failed read leaves nulls instead, and must not be mistaken for this.
  const guardiansUnset = guardians.every(g => g !== null && g.toLowerCase() === ZERO_ADDRESS)

  // Lectura de localStorage tras montar (evita mismatch de hidratación SSR)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAtomicEnabled(getAtomicBatchEnabled())
    setBundlerEnabled(getUseBundler())
    const mg = getMaxGasOverride()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (mg) setMaxGas(mg.toString())
  }, [])
  const toggleAtomic = () => {
    const v = !atomicEnabled
    setAtomicBatchEnabled(v)
    setAtomicEnabled(v)
  }
  // Quien adelanta el gas. Apagado = lo paga la wallet conectada (MetaMask),
  // igual que al crear la wallet. La passkey sigue firmando la operacion.
  const toggleBundler = () => {
    const v = !bundlerEnabled
    setUseBundler(v)
    setBundlerEnabled(v)
  }
  const saveMaxGas = (raw: string) => {
    const digits = raw.replace(/[^\d]/g, '')
    setMaxGas(digits)
    try { setMaxGasOverride(digits ? BigInt(digits) : null) } catch { /* ignora */ }
  }

  useEffect(() => {
    if (!isLoaded || !walletAddress) return
    setLoadingChain(true)
    setChainError(false)

    // Only the guardians are read here. BVCC_FEE_WALLET used to be fetched alongside
    // them and never rendered — the same address for every wallet, so nothing to show.
    Promise.all([
      readGuardians(publicClient, walletAddress as Address),
      readRecoveryActive(publicClient, walletAddress as Address),
    ])
      .then(([slots, inProgress]) => {
        setGuardians(slots ? [...slots] : [null, null, null])
        setRecoveryInProgress(inProgress)
      })
      .catch(() => setChainError(true))
      .finally(() => setLoadingChain(false))
  }, [isLoaded, walletAddress, reloadGuardians]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSignOut = () => {
    localStorage.removeItem('bvcc_active_wallet')
    router.push('/')
  }

  const handleClearAll = () => {
    if (!window.confirm(t('settings.clearConfirm'))) return
    localStorage.removeItem('bvcc_wallet_credential')
    localStorage.removeItem('bvcc_active_wallet')
    localStorage.removeItem('bvcc_guardians')
    localStorage.removeItem('bvcc_address_book')
    forgetQuantumWallet()
    router.push('/')
  }

  const credDisplay = credentialId
    ? `${credentialId.slice(0, 20)}...`
    : t('settings.notAvailable')

  // Explorer of the ACTIVE network. This was hardcoded to Arbitrum Sepolia, so on any
  // other chain the links pointed at a testnet explorer where the address holds nothing —
  // which reads as "your wallet is empty", the opposite of what a verify link is for.
  const explorerBase = `${network.blockExplorer.url}/address/`

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
        .settings-section { animation: fadeUp 0.25s ease both; }
        .settings-section:nth-child(2) { animation-delay: 0.05s; }
        .settings-section:nth-child(3) { animation-delay: 0.1s; }
        .settings-section:nth-child(4) { animation-delay: 0.15s; }
        .btn-danger:hover { background: rgba(252,129,129,0.12) !important; }
        .btn-outline:hover { background: rgba(255,255,255,0.06) !important; }
      `}</style>

      <main style={{
        minHeight: '100vh',
        backgroundColor: COLORS.bg,
        padding: '32px 28px 80px',
      }}>
        <div style={{ maxWidth: '600px', margin: '0 auto' }}>

          {/* Back button */}
          <button
            onClick={() => router.back()}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              background: 'transparent', border: 'none', cursor: 'pointer',
              color: COLORS.textSecondary, fontSize: '13px', padding: '0',
              marginBottom: '28px', transition: 'color 0.15s',
            }}
            onMouseEnter={e => (e.currentTarget.style.color = COLORS.textPrimary)}
            onMouseLeave={e => (e.currentTarget.style.color = COLORS.textSecondary)}
          >
            <IconBack />
            {t('settings.back')}
          </button>

          {/* Page title */}
          <h1 style={{
            fontSize: '20px', fontWeight: '600', color: COLORS.textPrimary,
            letterSpacing: '-0.02em', margin: '0 0 32px',
          }}>
            {t('settings.title')}
          </h1>

          {/* ── Sección 1: Red actual ─────────────────────────── */}
          <div className="settings-section" style={{ marginBottom: '28px' }}>
            <SectionLabel>{t('settings.sectionNetwork')}</SectionLabel>
            <Card>
              <Row>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: network.color, display: 'block', flexShrink: 0 }} />
                    <span style={{ fontSize: '14px', fontWeight: '500', color: COLORS.textPrimary }}>{network.name}</span>
                  </div>
                  <span style={{
                    fontSize: '11px', fontFamily: 'IBM Plex Mono, monospace',
                    color: COLORS.textSubtle, padding: '2px 7px',
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    border: `1px solid ${COLORS.border}`, borderRadius: '4px',
                  }}>
                    Chain ID {network.chainId}
                  </span>
                </div>
              </Row>
              {/* Your own address comes first: it is the one thing here that is yours,
                  and the one you need to copy to receive funds. It used to be missing
                  from this page entirely, visible only inside the explorer link. */}
              <Row>
                {walletAddress ? (
                  <AddressRow
                    label={t('settings.yourWallet')}
                    address={walletAddress}
                    explorerUrl={`${explorerBase}${walletAddress}`}
                    explorerName={network.blockExplorer.name}
                    copyLabel={t('settings.copyBtn')}
                    notAvailableLabel={t('settings.notAvailable')}
                  />
                ) : (
                  <span style={{ fontSize: '13px', color: COLORS.textSubtle }}>{t('settings.noActiveWallet')}</span>
                )}
              </Row>
              {/* Which contract this actually is. Wallets cannot be upgraded in place, so
                  the generation decides whether the owner needs to migrate — and it was
                  not shown anywhere. Read from the deployed bytecode, not from config. */}
              {walletAddress && (
                <Row>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ margin: '0 0 2px', fontSize: '11px', color: COLORS.textSubtle }}>{t('settings.contract')}</p>
                      <span style={{ fontSize: '12px', fontFamily: 'IBM Plex Mono, monospace', color: COLORS.textSecondary }}>
                        {identity.isLoading
                          ? t('settings.loading')
                          : identity.contractName ?? t('settings.notAvailable')}
                      </span>
                      {identity.createdAt && (
                        <p style={{ margin: '4px 0 0', fontSize: '11px', color: COLORS.textSubtle }}>
                          {t('settings.createdOn', { date: formatDate(identity.createdAt, lang) })}
                        </p>
                      )}
                    </div>
                    {identity.isCurrent !== null && (
                      <span style={{
                        flexShrink: 0, fontSize: '10.5px', fontWeight: 600,
                        letterSpacing: '0.06em', textTransform: 'uppercase',
                        padding: '3px 8px', borderRadius: '4px',
                        color: identity.isCurrent ? '#68d391' : '#f6ad55',
                        backgroundColor: identity.isCurrent ? 'rgba(56,161,105,0.08)' : 'rgba(246,173,85,0.08)',
                        border: `1px solid ${identity.isCurrent ? 'rgba(56,161,105,0.22)' : 'rgba(246,173,85,0.28)'}`,
                      }}>
                        {identity.isCurrent ? t('settings.upToDate') : t('settings.outdated')}
                      </span>
                    )}
                  </div>
                  {identity.isCurrent === false && (
                    <p style={{ margin: '8px 0 0', fontSize: '11.5px', lineHeight: 1.5, color: '#f6ad55' }}>
                      {t('settings.migrateNotice')}
                    </p>
                  )}
                </Row>
              )}
              {/* The EntryPoint address used to sit here. It is identical on all six
                  networks and for every user, so it said nothing about *this* wallet —
                  hex noise on a user-facing page. It is in docs/contracts.md and on the
                  explorer for anyone who needs it. The fee actually depends on the
                  wallet's own type, so it earns the row. */}
              {walletAddress && identity.generation && (
                <Row last>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px' }}>
                    <p style={{ margin: 0, fontSize: '11px', color: COLORS.textSubtle }}>{t('settings.feeRate')}</p>
                    <span style={{ fontSize: '12.5px', fontFamily: 'IBM Plex Mono, monospace', color: COLORS.textSecondary }}>
                      {feeRateLabel(feeNumerator(walletTypeValue))}%
                    </span>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: '11px', color: COLORS.textSubtle, lineHeight: 1.5 }}>
                    {t('settings.feeRateNote')}
                  </p>
                </Row>
              )}
            </Card>
          </div>


          {/* ── Redes activas: dónde existe esta wallet ────────── */}
          {walletAddress && (
            <div className="settings-section" style={{ marginBottom: '28px' }}>
              <SectionLabel>{t('settings.sectionActiveNetworks')}</SectionLabel>
              <Card>
                <Row last={!activeNetworks.data?.length}>
                  <p style={{ margin: 0, fontSize: '12px', color: COLORS.textSecondary }}>
                    {activeNetworks.isLoading
                      ? t('settings.activeNetworksLoading')
                      : activeNetworks.data?.length
                        ? t('settings.activeNetworksDesc')
                        : t('settings.activeNetworksNone')}
                  </p>
                </Row>
                {activeNetworks.data?.map((n, i, arr) => (
                  <Row key={n.chainId} last={i === arr.length - 1}>
                    <a
                      href={explorerAddressUrl(n, walletAddress)}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'flex', alignItems: 'center', gap: '10px',
                        textDecoration: 'none',
                      }}
                    >
                      <NetworkLogo network={n} size={20} />
                      <span style={{ flex: 1, fontSize: '13px', fontWeight: 500, color: COLORS.textPrimary }}>
                        {n.name}
                        {n.chainId === network.chainId && (
                          <span style={{ marginLeft: '8px', fontSize: '10px', color: COLORS.gold, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                            {t('settings.sectionNetwork')}
                          </span>
                        )}
                      </span>
                      <span style={{ fontSize: '12px', color: COLORS.gold, whiteSpace: 'nowrap' }}>
                        {n.blockExplorer.name} ↗
                      </span>
                    </a>
                  </Row>
                ))}
              </Card>
            </div>
          )}

          {/* ── Sección 3: Guardians ──────────────────────────── */}
          {/* A BVCC Quantum Wallet account has no guardians (yet): its key lives on the device. */}
          {walletTypeValue !== 2 && (
          <div className="settings-section" style={{ marginBottom: '28px' }}>
            <SectionLabel>{t('settings.sectionGuardians')}</SectionLabel>
            <Card>
              {guardians.map((g, i) => (
                <Row key={i} last={i === 2}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{
                      flexShrink: 0,
                      width: '20px', height: '20px',
                      borderRadius: '50%',
                      backgroundColor: 'rgba(255,255,255,0.04)',
                      border: `1px solid ${COLORS.border}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '10px', color: COLORS.textSubtle, fontWeight: '600',
                    }}>
                      {i + 1}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {loadingChain ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Spinner />
                          <span style={{ fontSize: '12px', color: COLORS.textSubtle }}>{t('settings.loading')}</span>
                        </div>
                      ) : (
                        <AddressRow
                          address={g}
                          explorerUrl={g ? `${explorerBase}${g}` : undefined}
                          explorerName={network.blockExplorer.name}
                          copyLabel={t('settings.copyBtn')}
                          notAvailableLabel={t('settings.notAvailable')}
                        />
                      )}
                    </div>
                  </div>
                </Row>
              ))}
              {!loadingChain && guardiansUnset && walletAddress && (
                <GuardianSetup
                  walletAddress={walletAddress as Address}
                  credentialId={credentialId}
                  onDone={() => setReloadGuardians(n => n + 1)}
                />
              )}

              {/* ── Rotación ──────────────────────────────────────────────────
                  Un guardián cuya clave se pierde, o que deja de ser de fiar, era
                  permanente durante toda la vida de la wallet: el contrato sí deja
                  reemplazarlos, pero la app no llamaba a `setGuardians` en ningún
                  sitio más que en el alta.

                  Pero SOLO desde V4. En V3 esto no existe de dos formas a la vez:
                  su `setGuardians` no lleva el parámetro del credentialId (así que
                  la llamada de la app no encuentra selector y se va al fallback), y
                  aunque lo llevara, el contrato rechaza volver a fijarlos. Ofrecer
                  el botón ahí es cobrar gas por algo que no puede salir bien —
                  medido en Arbitrum One el 2026-08-25, con gas pagado. */}
              {!loadingChain && !guardiansUnset && walletAddress && guardians.every(Boolean) && (
                identity.isCurrent === false ? (
                  <div style={{ padding: '14px 20px', borderTop: `1px solid rgba(255,255,255,0.04)` }}>
                    <p style={{ margin: 0, fontSize: '11.5px', color: COLORS.textSubtle, lineHeight: 1.6 }}>
                      {t('settings.guardianRotateOldGeneration')
                        .replace('{generation}', identity.generation ?? '—')}
                    </p>
                  </div>
                ) : identity.isCurrent !== true ? null
                : recoveryInProgress === true ? (
                  <div style={{ padding: '14px 20px', borderTop: `1px solid rgba(255,255,255,0.04)` }}>
                    <p style={{ margin: 0, fontSize: '11.5px', color: COLORS.textSecondary, lineHeight: 1.6 }}>
                      ⚠ {t('settings.guardianRotateBlocked')}
                    </p>
                    <button
                      onClick={() => router.push('/wallet/cancel-recovery')}
                      style={{
                        marginTop: '10px', padding: '8px 12px',
                        background: 'rgba(255,255,255,0.04)', border: `1px solid ${COLORS.border}`,
                        borderRadius: '5px', color: COLORS.textSecondary,
                        fontSize: '12px', cursor: 'pointer',
                      }}
                    >
                      {t('settings.guardianRotateBlockedCta')}
                    </button>
                  </div>
                ) : recoveryInProgress === false ? (
                  rotatingGuardians ? (
                    <GuardianSetup
                      mode="rotate"
                      walletAddress={walletAddress as Address}
                      credentialId={credentialId}
                      currentGuardians={guardians}
                      onCancel={() => setRotatingGuardians(false)}
                      onDone={() => { setRotatingGuardians(false); setReloadGuardians(n => n + 1) }}
                    />
                  ) : (
                    <div style={{ padding: '12px 20px', borderTop: `1px solid rgba(255,255,255,0.04)` }}>
                      <button
                        onClick={() => setRotatingGuardians(true)}
                        style={{
                          padding: '8px 12px',
                          background: 'rgba(255,255,255,0.04)', border: `1px solid ${COLORS.border}`,
                          borderRadius: '5px', color: COLORS.textSecondary,
                          fontSize: '12px', fontWeight: 500, cursor: 'pointer',
                        }}
                      >
                        {t('settings.guardianRotateCta')}
                      </button>
                    </div>
                  )
                ) : null
              )}
              <div style={{
                padding: '12px 20px',
                borderTop: `1px solid rgba(255,255,255,0.04)`,
                backgroundColor: 'rgba(255,255,255,0.01)',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
              }}>
                <p style={{ margin: 0, fontSize: '11px', color: COLORS.textSubtle, lineHeight: '1.5' }}>
                  {t('settings.guardiansHint')}
                </p>
                <button
                  onClick={() => router.push('/recover')}
                  className="btn-outline"
                  style={{
                    flexShrink: 0,
                    padding: '6px 12px',
                    background: 'rgba(255,255,255,0.04)',
                    border: `1px solid ${COLORS.border}`,
                    borderRadius: '5px',
                    color: COLORS.textSecondary,
                    fontSize: '12px', fontWeight: '500',
                    cursor: 'pointer', transition: 'background 0.15s',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t('settings.manageRecovery')}
                </button>
              </div>
            </Card>
          </div>
          )}

          {/* ── Sección: Seguridad ────────────────────────────── */}
          <div className="settings-section" style={{ marginBottom: '28px' }}>
            <SectionLabel>{t('settings.sectionSecurity')}</SectionLabel>
            <Card>
              <Row>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px' }}>
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 600, color: COLORS.textPrimary }}>
                      {t('settings.bundlerTitle')}
                    </p>
                    <p style={{ margin: '0 0 8px', fontSize: '11px', color: COLORS.textSecondary, lineHeight: 1.6 }}>
                      {t('settings.bundlerDesc')}
                    </p>
                    <p style={{ margin: 0, fontSize: '11px', color: COLORS.textSecondary, lineHeight: 1.6 }}>
                      {bundlerEnabled ? t('settings.bundlerOn') : t('settings.bundlerOff')}
                    </p>
                  </div>
                  <button
                    onClick={toggleBundler}
                    role="switch"
                    aria-checked={bundlerEnabled}
                    style={{
                      flexShrink: 0, width: '44px', height: '26px', borderRadius: '13px',
                      border: 'none', cursor: 'pointer', position: 'relative',
                      background: bundlerEnabled ? COLORS.gold : 'rgba(255,255,255,0.12)',
                      transition: 'background 0.15s',
                    }}
                  >
                    <span style={{
                      position: 'absolute', top: '3px', left: bundlerEnabled ? '21px' : '3px',
                      width: '20px', height: '20px', borderRadius: '50%',
                      background: bundlerEnabled ? '#000' : '#f0f4f8',
                      transition: 'left 0.15s',
                    }} />
                  </button>
                </div>
              </Row>
              <Row>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px' }}>
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 600, color: COLORS.textPrimary }}>
                      {t('settings.atomicTitle')}
                    </p>
                    <p style={{ margin: '0 0 8px', fontSize: '11px', color: COLORS.textSecondary, lineHeight: 1.6 }}>
                      {t('settings.atomicDesc')}
                    </p>
                    {quantumWalletFor(walletAddress) && (
                      <p style={{ margin: '0 0 8px', fontSize: '11px', color: COLORS.textSecondary, lineHeight: 1.6 }}>
                        {t('settings.atomicQuantum')}
                      </p>
                    )}
                    <p style={{ margin: 0, fontSize: '11px', color: '#fc8181', lineHeight: 1.6 }}>
                      ⚠️ {t('settings.atomicWarn')}
                    </p>
                  </div>
                  <button
                    onClick={toggleAtomic}
                    role="switch"
                    aria-checked={atomicEnabled}
                    style={{
                      flexShrink: 0, width: '44px', height: '26px', borderRadius: '13px',
                      border: 'none', cursor: 'pointer', position: 'relative',
                      background: atomicEnabled ? COLORS.gold : 'rgba(255,255,255,0.12)',
                      transition: 'background 0.15s',
                    }}
                  >
                    <span style={{
                      position: 'absolute', top: '3px', left: atomicEnabled ? '21px' : '3px',
                      width: '20px', height: '20px', borderRadius: '50%',
                      background: atomicEnabled ? '#000' : '#f0f4f8',
                      transition: 'left 0.15s',
                    }} />
                  </button>
                </div>
              </Row>
              <Row last>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px' }}>
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 600, color: COLORS.textPrimary }}>
                      {t('settings.maxGasTitle')}
                    </p>
                    <p style={{ margin: 0, fontSize: '11px', color: COLORS.textSecondary, lineHeight: 1.6 }}>
                      {t('settings.maxGasDesc')}
                    </p>
                  </div>
                  <input
                    value={maxGas}
                    onChange={(e) => saveMaxGas(e.target.value)}
                    inputMode="numeric"
                    placeholder={t('settings.maxGasAuto')}
                    style={{
                      flexShrink: 0, width: '110px', padding: '7px 9px',
                      background: '#06080f', border: `1px solid ${COLORS.border}`,
                      borderRadius: '6px', color: COLORS.textPrimary,
                      fontSize: '13px', fontFamily: 'IBM Plex Mono, monospace', textAlign: 'right',
                    }}
                  />
                </div>
              </Row>
            </Card>
          </div>

          {/* ── Sección 4: Sesión y datos ─────────────────────── */}
          <div className="settings-section" style={{ marginBottom: '28px' }}>
            <SectionLabel>{t('settings.sectionSession')}</SectionLabel>
            <Card>
              <Row>
                <p style={{ margin: '0 0 4px', fontSize: '11px', color: COLORS.textSubtle }}>{t('settings.credentialId')}</p>
                <span style={{
                  fontSize: '12px', fontFamily: 'IBM Plex Mono, monospace',
                  color: COLORS.textSecondary, wordBreak: 'break-all',
                }}>
                  {credDisplay}
                </span>
              </Row>
              <Row>
                <button
                  onClick={handleSignOut}
                  className="btn-outline"
                  style={{
                    width: '100%', padding: '10px',
                    background: 'rgba(255,255,255,0.03)',
                    border: `1px solid ${COLORS.border}`,
                    borderRadius: '6px',
                    color: COLORS.textSecondary,
                    fontSize: '13px', fontWeight: '500',
                    cursor: 'pointer', transition: 'background 0.15s',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px',
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  {t('settings.signOut')}
                </button>
              </Row>
              <Row last>
                <button
                  onClick={handleClearAll}
                  className="btn-danger"
                  style={{
                    width: '100%', padding: '10px',
                    background: 'rgba(252,129,129,0.06)',
                    border: '1px solid rgba(252,129,129,0.2)',
                    borderRadius: '6px',
                    color: '#fc8181',
                    fontSize: '13px', fontWeight: '500',
                    cursor: 'pointer', transition: 'background 0.15s',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px',
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6M14 11v6" />
                    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                  </svg>
                  {t('settings.clearAll')}
                </button>
              </Row>
            </Card>
          </div>

          {/* ── Desarrolladores: documentación en otra pestaña ── */}
          <div className="settings-section" style={{ marginBottom: '28px' }}>
            <SectionLabel>{t('settings.sectionDevelopers')}</SectionLabel>
            <a
              href="/docs"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'flex', alignItems: 'center', gap: '14px',
                padding: '16px 18px',
                backgroundColor: 'rgba(212,175,55,0.06)',
                border: '1px solid rgba(212,175,55,0.35)',
                borderRadius: '8px',
                textDecoration: 'none',
              }}
            >
              <span style={{
                flexShrink: 0, width: '36px', height: '36px', borderRadius: '8px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                backgroundColor: 'rgba(212,175,55,0.12)', color: COLORS.gold,
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="16 18 22 12 16 6" />
                  <polyline points="8 6 2 12 8 18" />
                </svg>
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: COLORS.gold }}>
                  {t('settings.devDocsTitle')}
                </span>
                <span style={{ display: 'block', fontSize: '12px', color: COLORS.textSecondary, marginTop: '2px' }}>
                  {t('settings.devDocsDesc')}
                </span>
              </span>
              {/* Opens in a new tab */}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={COLORS.gold} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                <polyline points="15 3 21 3 21 9" />
                <line x1="10" y1="14" x2="21" y2="3" />
              </svg>
            </a>
          </div>

          {/* ── Sección 5: Legal ──────────────────────────────── */}
          <div className="settings-section" style={{ marginBottom: '28px' }}>
            <SectionLabel>{t('legal.footerHeading')}</SectionLabel>
            <Card>
              <Row last>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {[
                    { href: '/legal/terms', key: 'terms' },
                    { href: '/legal/risk-disclosure', key: 'risk' },
                    { href: '/legal/non-custodial', key: 'nonCustodial' },
                    { href: '/legal/agent-wallet', key: 'agent' },
                    { href: '/legal/swap-fast', key: 'swap' },
                    { href: '/legal/fees', key: 'fees' },
                    { href: '/legal/privacy', key: 'privacy' },
                  ].map((l, i, arr) => (
                    <Link
                      key={l.key}
                      href={l.href}
                      style={{
                        padding: '10px 2px',
                        fontSize: '13px',
                        color: COLORS.textSecondary,
                        textDecoration: 'none',
                        borderBottom: i < arr.length - 1 ? `1px solid ${COLORS.border}` : 'none',
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      }}
                    >
                      {t(`legal.nav.${l.key}`)}
                      <span style={{ color: COLORS.textSubtle }}>›</span>
                    </Link>
                  ))}
                </div>
              </Row>
            </Card>
          </div>

          {/* Version footer */}
          <p style={{
            textAlign: 'center',
            fontSize: '11px',
            color: COLORS.textSubtle,
            fontFamily: 'IBM Plex Mono, monospace',
            letterSpacing: '0.05em',
            marginTop: '8px',
          }}>
            BVCC Wallet · {t('settings.version')}
          </p>

        </div>
      </main>
    </>
  )
}
