'use client'
import { Suspense, useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useAccount, useSendTransaction, useSwitchChain, useWriteContract } from 'wagmi'
import { createPublicClient, formatEther, getAddress, toHex, type Abi, type Address, type Hex } from 'viem'
import ConnectButton from '@/components/ConnectButton'
import LanguageSwitcher from '@/components/LanguageSwitcher'
import QuantumSignPrompt from '@/components/QuantumSignPrompt'
import { useNetwork } from '@/lib/NetworkContext'
import { useI18n } from '@/lib/i18n/I18nContext'
import { rpcTransport } from '@/lib/rpc'
import { getPrefundNeed } from '@/lib/prefund'
import {
  ML_DSA_65, QUANTUM_ACCOUNT_ABI, QUANTUM_KEY_FACTORY_ABI, QUANTUM_WALLET_FACTORY_ABI,
  isQuantumWalletOf, readKeyRegistration, readQuantumDeployment,
} from '@/lib/quantum/contracts'
import { connectDevice, disconnectDevice, isWebSerialAvailable, useQuantumDevice, useWebSerialAvailable } from '@/lib/quantum/device'
import {
  QUANTUM_PREVERIFICATION_GAS, QUANTUM_VERIFICATION_GAS, bindOnDevice, enterQuantumWallet, quantumWalletAddress,
} from '@/lib/quantum/wallet'
import { quantumErrorText } from '@/lib/quantum/errors'
import QuantumFirmwareInstaller from '@/components/QuantumFirmwareInstaller'

/**
 * BVCC Quantum Wallet: enter or create the ERC-4337 account owned by the ML-DSA-65 key of the
 * USB hardware wallet. The wallet address derives from the device key alone (CREATE2 clone,
 * salt keccak256(publicKey)), so the device and this page compute it independently.
 *
 * Creating it takes three transactions from the connected wallet (MetaMask / WalletConnect):
 * registerA and registerT store the key precomputation the account verifies with (permissionless,
 * once per key and chain), then createWallet with the binding the device signs after showing
 * the wallet address and the key fingerprint. On a network where the contracts are not
 * deployed yet, the page says so and creates nothing.
 */

const C = {
  bg: '#06080f',
  card: '#0d1117',
  border: 'rgba(255,255,255,0.07)',
  gold: '#D4AF37',
  goldDim: 'rgba(212,175,55,0.08)',
  goldBorder: 'rgba(212,175,55,0.25)',
  text: '#f0f4f8',
  muted: '#8892a4',
  subtle: '#4a5568',
  ok: '#68d391',
  error: '#fc8181',
}

/** Gas a quantum wallet's costliest operation reserves (a swap: 1.2M call gas). */
const FUNDING_GAS = QUANTUM_VERIFICATION_GAS + 1_200_000n + QUANTUM_PREVERIFICATION_GAS

type Phase = 'idle' | 'registerA' | 'registerT' | 'bind' | 'create'
type TxStage = 'wallet' | 'network' | null

export default function QuantumPage() {
  return (
    <Suspense fallback={null}>
      <QuantumAccess />
    </Suspense>
  )
}

function QuantumAccess() {
  const router = useRouter()
  const { t } = useI18n()
  const { network, networks, setNetworkByChainId } = useNetwork()
  const expected = useSearchParams().get('wallet')
  const device = useQuantumDevice()
  const { address: payer, chainId: payerChainId } = useAccount()
  const { writeContractAsync } = useWriteContract()
  const { switchChainAsync } = useSwitchChain()
  const { sendTransactionAsync } = useSendTransaction()

  const [connecting, setConnecting] = useState(false)
  // The first installation of the firmware (a board as it comes from the factory).
  const [installing, setInstalling] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [txStage, setTxStage] = useState<TxStage>(null)
  const [funding, setFunding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The device's binding, kept so that a failed createWallet (wallet not authorized, gas,
  // network) can be retried without approving on the device again. It is public, never
  // expires, and only ever creates this key's wallet on this factory and logic.
  const [binding, setBinding] = useState<{ key: string; signature: Hex } | null>(null)

  const supported = useWebSerialAvailable()
  // The pinned generation whose wallet is the one asked for (?wallet=), else the network's.
  const q = useMemo(() => {
    if (!device || !expected) return network.quantum
    return network.quantumGenerations.find((g) =>
      quantumWalletAddress(g.factory, g.implementation, device.keyHash).toLowerCase() === expected.toLowerCase(),
    ) ?? network.quantum
  }, [network, device, expected])
  const quantumNetworks = networks.filter((n) => n.quantum)
  const testnets = quantumNetworks.filter((n) => n.isTestnet)
  const mainnets = quantumNetworks.filter((n) => !n.isTestnet)
    .sort((a, b) => MAINNET_ORDER.indexOf(a.chainId) - MAINNET_ORDER.indexOf(b.chainId))
  const client = useMemo(
    () => createPublicClient({ chain: network.viemChain, transport: rpcTransport(network) }),
    [network],
  )
  const wallet = device && q ? quantumWalletAddress(q.factory, q.implementation, device.keyHash) : null

  // A port granted before reopens without asking.
  useEffect(() => {
    if (isWebSerialAvailable()) connectDevice(false).catch(() => { /* the button stays */ })
  }, [])

  const status = useQuery({
    queryKey: ['quantumWallet', network.chainId, device?.keyHash, q?.implementation],
    enabled: !!device && !!q && !!wallet,
    queryFn: async () => {
      const deployment = await readQuantumDeployment(client, q!)
      if (!deployment.ready) return { deployment, exists: false, ours: null, registration: null, need: null }
      const onChain = await client.readContract({
        address: q!.factory, abi: QUANTUM_WALLET_FACTORY_ABI, functionName: 'getWalletAddress', args: [device!.keyHash],
      })
      if (getAddress(onChain) !== wallet) throw new Error('The factory and the device disagree on the wallet address.')
      const code = await client.getCode({ address: wallet! })
      const exists = !!code && code !== '0x'
      const ours = exists ? await isQuantumWalletOf(client, q!, wallet!) : null
      const registration = exists ? null : await readKeyRegistration(client, q!, device!.keyHash)
      const need = exists && ours ? await getPrefundNeed(wallet!, network, FUNDING_GAS) : null
      return { deployment, exists, ours, registration, need }
    },
  })

  async function handleConnect() {
    setConnecting(true)
    setError(null)
    try {
      await connectDevice(true)
    } catch (e) {
      setError(quantumErrorText(t, e))
    } finally {
      setConnecting(false)
    }
  }

  async function ensurePayerChain() {
    if (!payer) throw new Error(t('quantum.connectEoa'))
    if (payerChainId !== network.chainId) await switchChainAsync({ chainId: network.chainId })
  }

  async function sendAndWait(request: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }) {
    setTxStage('wallet')
    const hash = await writeContractAsync({ ...request, chainId: network.chainId } as Parameters<typeof writeContractAsync>[0])
    setTxStage('network')
    const receipt = await client.waitForTransactionReceipt({ hash })
    setTxStage(null)
    if (receipt.status !== 'success') throw new Error(t('quantum.txReverted', { hash }))
  }

  async function handleCreate() {
    if (!device || !q || !wallet) return
    setError(null)
    try {
      await ensurePayerChain()
      const publicKey: Hex = toHex(device.publicKey)
      // Read again: another tab, or anyone, may have registered the key meanwhile.
      const registration = await readKeyRegistration(client, q, device.keyHash)
      if (!registration.aStored) {
        setPhase('registerA')
        await sendAndWait({ address: q.keyFactory, abi: QUANTUM_KEY_FACTORY_ABI, functionName: 'registerA', args: [ML_DSA_65, publicKey] })
      }
      if (!registration.tStored) {
        setPhase('registerT')
        await sendAndWait({ address: q.keyFactory, abi: QUANTUM_KEY_FACTORY_ABI, functionName: 'registerT', args: [ML_DSA_65, publicKey] })
      }
      const bindingKey = `${q.factory}:${q.implementation}:${device.keyHash}`.toLowerCase()
      let bindingSignature = binding?.key === bindingKey ? binding.signature : null
      if (!bindingSignature) {
        setPhase('bind')
        bindingSignature = await bindOnDevice({ factory: q.factory, implementation: q.implementation, keyHash: device.keyHash })
        setBinding({ key: bindingKey, signature: bindingSignature })
      }
      setPhase('create')
      await sendAndWait({
        address: q.factory, abi: QUANTUM_WALLET_FACTORY_ABI, functionName: 'createWallet', args: [publicKey, bindingSignature],
      })
      // Whoever sent it, what matters is what now sits at the address.
      const fingerprint = await client.readContract({ address: wallet, abi: QUANTUM_ACCOUNT_ABI, functionName: 'publicKeySha256' })
      if (!(await isQuantumWalletOf(client, q, wallet)) || fingerprint.slice(2).toLowerCase() !== device.fingerprint) {
        throw new Error(t('quantum.createdCheckFailed'))
      }
      await status.refetch()
    } catch (e) {
      setError(quantumErrorText(t, e))
    } finally {
      setPhase('idle')
      setTxStage(null)
    }
  }

  async function handleFund(amount: bigint) {
    if (!wallet) return
    setError(null)
    setFunding(true)
    try {
      await ensurePayerChain()
      const hash = await sendTransactionAsync({ to: wallet, value: amount, chainId: network.chainId })
      await client.waitForTransactionReceipt({ hash })
      await status.refetch()
    } catch (e) {
      setError(quantumErrorText(t, e))
    } finally {
      setFunding(false)
    }
  }

  function handleEnter() {
    if (!device || !q || !wallet) return
    enterQuantumWallet({
      wallet, keyHash: device.keyHash, fingerprint: device.fingerprint,
      factory: q.factory, implementation: q.implementation,
    })
    router.push('/wallet')
  }

  const busy = phase !== 'idle'
  const data = status.data
  const expectedMismatch = !!expected && !!wallet && expected.toLowerCase() !== wallet.toLowerCase()

  return (
    <div style={{ position: 'relative', minHeight: '100vh', background: C.bg, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', gap: '48px', padding: '40px 20px' }}>
      <style>{SIDE_BOARD_CSS}</style>
      <QuantumSignPrompt />
      <LogoRain />
      <SideBoard items={[
        ['/quantum-device/s3-logo.webp', 1100, 721, t('quantum.board.s335')],
        ['/quantum-device/s3-unlock.webp', 1100, 721, t('quantum.board.s335')],
      ]} />
      <div style={{ position: 'relative', zIndex: 2, width: '100%', maxWidth: '520px', flexShrink: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
          <button
            onClick={() => router.push('/?step=access')}
            style={{ background: 'transparent', border: 'none', color: C.muted, fontSize: '12px', cursor: 'pointer', padding: '4px 0' }}
          >
            ← {t('quantum.back')}
          </button>
          <LanguageSwitcher />
        </div>
        <h1 style={{ margin: '0 0 4px', fontSize: '22px', fontWeight: 600, color: C.text }}>{t('quantum.name')}</h1>
        <p style={{ margin: '0 0 24px', fontSize: '13px', color: C.muted }}>{t('quantum.tagline')}</p>

        {/* ── 1. Device ─────────────────────────────────────────────────── */}
        <Card title={`1 · ${t('quantum.deviceTitle')}`}>
          {!supported ? (
            <p style={{ ...P, color: C.error }}>{t('quantum.err.UNSUPPORTED')}</p>
          ) : !device ? (
            <>
              <p style={P}>{t('quantum.deviceBody')}</p>
              {!installing && (
                <GoldButton onClick={handleConnect} disabled={connecting}>
                  {connecting ? t('quantum.connecting') : t('quantum.connectDevice')}
                </GoldButton>
              )}
              {installing ? (
                <QuantumFirmwareInstaller onClose={() => setInstalling(false)} onInstalled={() => { setInstalling(false); setError(null) }} />
              ) : (
                <button
                  className="q-install-entry"
                  onClick={() => { setError(null); setInstalling(true) }}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: '8px 10px', margin: '14px auto 0', background: 'transparent', border: 'none', color: C.muted, fontSize: '12.5px', cursor: 'pointer', padding: 0 }}
                >
                  <span>{t('quantum.install.entryQuestion')}</span>
                  <span className="q-install-btn">
                    {t('quantum.install.entryButton')}
                  </span>
                </button>
              )}
            </>
          ) : (
            <>
              <Field label={t('quantum.boardModel')} value={t(`quantum.board.${device.board}`)} />
              <Field label={t('quantum.firmware')} value={device.firmware} />
              <Field
                label={t('quantum.fingerprint')}
                value={<span style={{ fontFamily: 'monospace' }}>{device.fingerprint.slice(0, 32)}<br />{device.fingerprint.slice(32)}</span>}
              />
              <p style={{ ...P, fontSize: '11.5px', color: C.subtle }}>{t('quantum.fingerprintHint')}</p>
              <button
                onClick={() => { void disconnectDevice() }}
                disabled={busy}
                style={{ background: 'transparent', border: 'none', color: C.subtle, fontSize: '12px', cursor: 'pointer', padding: 0 }}
              >
                {t('quantum.disconnectDevice')}
              </button>
            </>
          )}
        </Card>

        {/* ── 2. Network ────────────────────────────────────────────────── */}
        <Card title={`2 · ${t('quantum.network')}`}>
          {([['testnet', testnets], ['mainnet', mainnets]] as const).map(([group, list]) => list.length > 0 && (
            <div key={group} style={{ marginBottom: '12px' }}>
              <div style={{ fontSize: '10.5px', color: C.subtle, letterSpacing: '0.08em', textTransform: 'uppercase', fontWeight: 600, margin: '0 0 7px' }}>
                {t(`quantum.${group}`)}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {list.map((n) => (
                  <button
                    key={n.chainId}
                    onClick={() => setNetworkByChainId(n.chainId)}
                    disabled={busy}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '7px',
                      padding: '7px 12px 7px 8px', borderRadius: '7px', fontSize: '12.5px', cursor: busy ? 'default' : 'pointer',
                      background: n.chainId === network.chainId ? C.goldDim : 'transparent',
                      border: `1px solid ${n.chainId === network.chainId ? C.goldBorder : C.border}`,
                      color: n.chainId === network.chainId ? C.gold : C.muted,
                    }}
                  >
                    <Image src={n.logo} alt="" width={18} height={18} unoptimized style={{ borderRadius: '50%' }} />
                    {n.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!q && <p style={{ ...P, color: C.error, marginTop: '10px' }}>{t('quantum.networkUnsupported')}</p>}
        </Card>

        {/* ── 3. Wallet ─────────────────────────────────────────────────── */}
        {device && q && wallet && (
          <Card title={`3 · ${t('quantum.walletLabel')}`}>
            <Field label={t('quantum.walletLabel')} value={<span style={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{wallet}</span>} />
            <Field label={t('quantum.account')} value={t('quantum.accountV1')} />
            <p style={{ ...P, fontSize: '11.5px', color: C.subtle }}>{t('quantum.walletHint')}</p>
            {expectedMismatch && (
              <p style={{ ...P, color: C.error }}>{t('quantum.expectedMismatch', { wallet, expected: expected! })}</p>
            )}

            {status.isLoading && <p style={P}>{t('quantum.checking')}</p>}
            {status.error && <p style={{ ...P, color: C.error }}>{quantumErrorText(t, status.error)}</p>}

            {data && !data.deployment.ready && (
              <p style={{ ...P, color: C.error }}>{t('quantum.notDeployed', { network: network.name })}</p>
            )}

            {data?.exists && data.ours === false && <p style={{ ...P, color: C.error }}>{t('quantum.notOurs')}</p>}

            {data?.exists && data.ours && (
              <>
                <p style={{ ...P, color: C.ok }}>{t('quantum.walletExists', { network: network.name })}</p>
                {data.need && data.need.missing > 0n ? (
                  <div style={{ margin: '4px 0 14px', padding: '12px 14px', background: C.goldDim, border: `1px solid ${C.goldBorder}`, borderRadius: '8px' }}>
                    <p style={{ ...P, margin: '0 0 10px' }}>
                      {t('quantum.fundBody', { amount: shortEth(data.need.missing), symbol: network.nativeToken.symbol })}
                    </p>
                    {payer ? (
                      <button
                        onClick={() => handleFund(data.need!.missing)}
                        disabled={funding}
                        style={{ padding: '8px 12px', background: 'transparent', border: `1px solid ${C.goldBorder}`, borderRadius: '6px', color: C.gold, fontSize: '12px', cursor: funding ? 'wait' : 'pointer' }}
                      >
                        {funding ? t('quantum.waitingTx') : t('quantum.fundBtn', { amount: shortEth(data.need.missing), symbol: network.nativeToken.symbol })}
                      </button>
                    ) : (
                      <ConnectButton />
                    )}
                  </div>
                ) : data.need ? (
                  <p style={{ ...P, fontSize: '12px' }}>{t('quantum.funded')}</p>
                ) : null}
                <GoldButton onClick={handleEnter} disabled={expectedMismatch}>{t('quantum.enterBtn')}</GoldButton>
              </>
            )}

            {data && data.deployment.ready && !data.exists && (
              data.deployment.killed ? (
                <p style={{ ...P, color: C.error }}>{t('quantum.factoryKilled')}</p>
              ) : (
                <>
                  <h3 style={{ margin: '6px 0 6px', fontSize: '14px', color: C.text, fontWeight: 600 }}>{t('quantum.createTitle')}</h3>
                  <p style={P}>{t('quantum.createBody')}</p>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', margin: '0 0 14px' }}>
                    <span style={{ fontSize: '12px', color: C.muted }}>{payer ? t('quantum.payer') : t('quantum.connectEoa')}</span>
                    <ConnectButton />
                  </div>
                  <Steps
                    t={t}
                    phase={phase}
                    txStage={txStage}
                    done={{
                      registerA: !!data.registration?.aStored,
                      registerT: !!data.registration?.tStored,
                      bind: binding?.key === `${q.factory}:${q.implementation}:${device.keyHash}`.toLowerCase(),
                    }}
                  />
                  <GoldButton onClick={handleCreate} disabled={busy || !payer || expectedMismatch}>
                    {busy ? stepLabel(t, phase, txStage) : t('quantum.createBtn')}
                  </GoldButton>
                </>
              )
            )}
          </Card>
        )}

        {error && (
          <p style={{ margin: '0 0 16px', padding: '10px 14px', fontSize: '12.5px', color: C.error, background: 'rgba(252,129,129,0.06)', border: '1px solid rgba(252,129,129,0.2)', borderRadius: '8px', lineHeight: 1.6 }}>
            {error}
          </p>
        )}

        {/* Experimental status, at the bottom of the page */}
        <p style={{ margin: '8px 0 0', padding: '9px 12px', fontSize: '12px', lineHeight: 1.55, color: C.muted, background: C.goldDim, border: `1px solid ${C.goldBorder}`, borderRadius: '8px' }}>
          {t('quantum.experimental')}{' '}
          <a href="/legal/risk-disclosure" style={{ color: C.gold }}>{t('quantum.experimentalLink')}</a>
        </p>
      </div>
      <SideBoard items={[
        ['/quantum-device/board-summary.webp', 1100, 642, t('quantum.board.cyd28')],
        ['/quantum-device/board-logo.webp', 1100, 558, t('quantum.board.cyd28')],
      ]} />
    </div>
  )
}

const P: React.CSSProperties = { margin: '0 0 12px', fontSize: '13px', color: C.muted, lineHeight: 1.6 }

function shortEth(wei: bigint): string {
  const s = formatEther(wei)
  const [i, f = ''] = s.split('.')
  return f ? `${i}.${f.slice(0, 6).replace(/0+$/, '') || '0'}` : i
}

/** Mainnets in the order the docs list them. */
const MAINNET_ORDER = [1, 42161, 8453, 56, 137]

/** A drawn board beside the form on wide screens (decorative; hidden below 1180 px). */
const SIDE_BOARD_CSS = `
.q-install-btn { padding:5px 12px; border:1px solid ${C.gold}; border-radius:999px; color:${C.gold}; font-weight:700; white-space:nowrap;
  transition:color .25s ease, border-color .25s ease, box-shadow .25s ease, text-shadow .25s ease; }
.q-install-entry:hover .q-install-btn, .q-install-entry:focus-visible .q-install-btn { color:#7cc4ff; border-color:#4da3ff;
  text-shadow:0 0 6px rgba(77,163,255,.8); box-shadow:0 0 8px rgba(77,163,255,.7), 0 0 18px rgba(77,163,255,.35), inset 0 0 6px rgba(77,163,255,.3); }
.q-install-entry:hover > span:first-child { color:#cfe6ff; }
.q-side { display:none; position:sticky; top:120px; z-index:1; width:clamp(240px, 24vw, 400px); flex-shrink:1; pointer-events:none; }
.q-side-item { margin:0; animation:qFloat 7s ease-in-out infinite; }
.q-side-item + .q-side-item { margin-top:34px; animation-delay:-1.75s; }
.q-side:last-child .q-side-item { animation-delay:-3.5s; }
.q-side:last-child .q-side-item + .q-side-item { animation-delay:-5.25s; }
.q-side img { width:90%; display:block; margin:0 auto; height:auto; filter:drop-shadow(0 30px 40px rgba(0,0,0,.6)); }
.q-side:last-child img { width:76.5%; }
.q-side figcaption { margin-top:8px; text-align:center; font-size:12px; color:#8892a4; letter-spacing:.02em; }
.q-rain { position:absolute; inset:0; overflow:hidden; pointer-events:none; z-index:0; }
.q-rain span { position:absolute; top:0; bottom:0; width:17px; opacity:var(--o);
  background:url(/quantum-device/rain-mark.png) repeat-y center top / 17px auto;
  -webkit-mask-image:linear-gradient(to bottom, transparent 0%, rgba(0,0,0,.2) 52%, #000 68%, transparent 69.5%);
  mask-image:linear-gradient(to bottom, transparent 0%, rgba(0,0,0,.2) 52%, #000 68%, transparent 69.5%);
  -webkit-mask-size:100% 300%; mask-size:100% 300%; -webkit-mask-repeat:no-repeat; mask-repeat:no-repeat;
  animation:qRain var(--d) linear var(--w) infinite; }
@keyframes qRain { from { -webkit-mask-position:0 100%; mask-position:0 100% } to { -webkit-mask-position:0 0%; mask-position:0 0% } }
@media (prefers-reduced-motion:reduce) { .q-rain span { animation:none; -webkit-mask-image:none; mask-image:none; opacity:calc(var(--o) * .5); } }
@keyframes qFloat { 0%,100% { transform:translateY(0) } 50% { transform:translateY(-10px) } }
@media (min-width:1180px) { .q-side { display:block; } }
@media (prefers-reduced-motion:reduce) { .q-side-item { animation:none; } }
`

/** Columns of BVCC wallet marks falling in very dark grey behind the page, as on the S3's
 *  lock screen, from the top of the page: each column is lit by a moving band with a fading trail. Fixed values, so server and browser agree. */
const RAIN_COLUMNS = Array.from({ length: 36 }, (_, i) => ({
  left: `${(i * 100) / 36 + 0.6}%`,
  d: `${8 + ((i * 7) % 8)}s`,
  w: `-${(i * 13) % 19}s`,
  o: (0.07 + ((i * 5) % 7) * 0.012).toFixed(3),
}))

function LogoRain() {
  return (
    <div className="q-rain" aria-hidden="true">
      {RAIN_COLUMNS.map((c) => (
        <span key={c.left} style={{ left: c.left, ['--d' as string]: c.d, ['--w' as string]: c.w, ['--o' as string]: c.o }} />
      ))}
    </div>
  )
}

/** Board pictures beside the page, each with its model: the ESP32-S3 on the left, the 2.8" board on the right. */
function SideBoard({ items }: { items: [string, number, number, string][] }) {
  return (
    <aside className="q-side" aria-hidden="true">
      {items.map(([src, width, height, label]) => (
        <figure key={src} className="q-side-item">
          <Image src={src} alt="" width={width} height={height} sizes="400px" />
          <figcaption>{label}</figcaption>
        </figure>
      ))}
    </aside>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: '16px', padding: '18px', background: C.card, border: `1px solid ${C.border}`, borderRadius: '12px' }}>
      <h2 style={{ margin: '0 0 12px', fontSize: '11px', color: C.gold, letterSpacing: '0.08em', textTransform: 'uppercase', fontWeight: 600 }}>{title}</h2>
      {children}
    </section>
  )
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ marginBottom: '10px' }}>
      <div style={{ fontSize: '11px', color: C.subtle, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>{label}</div>
      <div style={{ fontSize: '13px', color: C.text }}>{value}</div>
    </div>
  )
}

function GoldButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        width: '100%', padding: '12px', border: 'none', borderRadius: '9px',
        background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', color: '#1a1505',
        fontSize: '13.5px', fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  )
}

function stepLabel(t: (k: string) => string, phase: Phase, txStage: TxStage): string {
  if (phase === 'bind') return t('quantum.waitingDevice')
  if (txStage === 'wallet') return t('quantum.confirmInWallet')
  if (txStage === 'network') return t('quantum.waitingTx')
  return t('quantum.stepRunning')
}

function Steps({ t, phase, txStage, done }: {
  t: (k: string) => string
  phase: Phase
  txStage: TxStage
  done: { registerA: boolean; registerT: boolean; bind: boolean }
}) {
  const order: Exclude<Phase, 'idle'>[] = ['registerA', 'registerT', 'bind', 'create']
  const labels = {
    registerA: t('quantum.stepRegisterA'), registerT: t('quantum.stepRegisterT'),
    bind: t('quantum.stepBind'), create: t('quantum.stepCreate'),
  }
  const current = order.indexOf(phase as Exclude<Phase, 'idle'>)
  return (
    <ol style={{ listStyle: 'none', margin: '0 0 14px', padding: 0 }}>
      {order.map((step, i) => {
        const isDone = (step !== 'create' && done[step]) || (current > i)
        const running = current === i
        return (
          <li key={step} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '6px 0', borderBottom: `1px solid ${C.border}`, fontSize: '12.5px' }}>
            <span style={{ color: running ? C.gold : isDone ? C.muted : C.text }}>{i + 1}. {labels[step]}</span>
            <span style={{ color: isDone ? C.ok : running ? C.gold : C.subtle, whiteSpace: 'nowrap' }}>
              {isDone ? t('quantum.stepDone') : running ? stepLabel(t, phase, txStage) : t('quantum.stepPending')}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
