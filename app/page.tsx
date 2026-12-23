'use client'
import Image from 'next/image'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { isAddress, createPublicClient, formatEther, type Address } from 'viem'
import {
  useConnect,
  useAccount,
  useSwitchChain,
  useWriteContract,
  useWaitForTransactionReceipt,
  useSendTransaction,
  useConnectionEffect,
} from 'wagmi'
import { QRCodeSVG } from 'qrcode.react'
import {
  registerWebAuthn, saveCredential, loadCredential, hasCredential,
  discoverCredentialId, WrongPasskeyError,
} from '@/lib/webauthn'
import { getWalletAddress, getAgentWalletAddress } from '@/lib/wallet'
import { validateGuardians, ZERO_ADDRESS } from '@/lib/guardianValidation'
import { BVCC_WALLET_FACTORY_ABI, BVCC_AGENT_WALLET_FACTORY_ABI, BVCC_WALLET_ABI, BVCC_WALLET_FACTORY_V5_ABI } from '@/lib/abis'
import { encodeSetGuardians, signCredentialForWallet, toBytes32 } from '@/lib/walletGeneration'
import { executeWithFaceId } from '@/lib/executeUserOp'
import { useSubmitUserOp } from '@/lib/useSubmitUserOp'
import { getPrefundNeed, type PrefundNeed } from '@/lib/prefund'
import { classifyTransferFailure, failureSummary, type TransferFailure } from '@/lib/txFailure'
import { useNetwork } from '@/lib/NetworkContext'
import { NETWORKS, getNetwork } from '@/lib/networks'
import MarketingLanding from '@/components/MarketingLanding'
import DisclaimerModal from '@/components/DisclaimerModal'
import { useI18n } from '@/lib/i18n/I18nContext'
import LanguageSwitcher from '@/components/LanguageSwitcher'
import { rpcTransport } from '@/lib/rpc'
import { QUANTUM_ACCOUNT_ABI, QUANTUM_WALLET_TYPE } from '@/lib/quantum/contracts'

type Step = 'landing' | 'access' | 'network' | 'walletType' | 'guardians' | 'confirm'

interface RegistrationData {
  pubKeyX: bigint
  pubKeyY: bigint
  credentialId: string
  /**
   * Whether this browser has proven it holds the passkey behind (pubKeyX, pubKeyY). A key
   * registered right here is proven by construction. A migration takes the key from the old
   * contract and the credential id from localStorage, which drift apart after a guardian
   * recovery — and the new address derives from the key, so deploying on an unproven pair
   * pays for a wallet nobody on this device can sign for.
   */
  ownerConfirmed: boolean
}

/** Onboarding stopped between the deploy and the passkey, because the wallet cannot pay yet. */
interface SetupStop {
  walletAddress: Address
  /** What to send, from the same estimate the confirm screen announced. */
  missing: bigint
  /** Why the transfer from the connected wallet failed; null when it did not throw. */
  failure: TransferFailure | null
  detail: string | null
}

const C = {
  bg: '#06080f',
  card: '#0d1117',
  border: 'rgba(255,255,255,0.07)',
  borderFocus: 'rgba(212,175,55,0.4)',
  gold: '#D4AF37',
  goldDim: 'rgba(212,175,55,0.08)',
  goldBorder: 'rgba(212,175,55,0.2)',
  text: '#f0f4f8',
  muted: '#8892a4',
  subtle: '#4a5568',
  error: '#fc8181',
  success: '#68d391',
  warn: '#e6b800',
}

// Browser-only values read with useSyncExternalStore: the static prerender and the first client render
// both see the server value, then React re-renders with the browser's, without a hydration mismatch.
const subscribeStorage = (onChange: () => void) => {
  window.addEventListener('storage', onChange)
  return () => window.removeEventListener('storage', onChange)
}
const subscribeNever = () => () => {}
const linksToAccess = () => new URLSearchParams(window.location.search).get('step') === 'access'
const onServer = () => false

function shortAddr(addr: string) {
  return addr.length >= 10 ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : addr
}

export default function Home() {
  const router = useRouter()
  const { t } = useI18n()
  const { network, setNetworkByChainId } = useNetwork()
  const walletExists = useSyncExternalStore(subscribeStorage, hasCredential, onServer)
  const [step, setStep] = useState<Step>('landing')
  // Deep link used by the outdated-wallet banner: land on the access screen instead of
  // the marketing page, so "create a V4 wallet" does not bounce the user to the front door.
  // Read from the browser rather than useSearchParams, which would force this page behind
  // a Suspense boundary and break the static prerender. Applied once, while rendering.
  const accessLink = useSyncExternalStore(subscribeNever, linksToAccess, onServer)
  const [accessLinkApplied, setAccessLinkApplied] = useState(false)
  if (accessLink && !accessLinkApplied) {
    setAccessLinkApplied(true)
    setStep('access')
  }

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [regData, setRegData] = useState<RegistrationData | null>(null)
  const [configuring, setConfiguring] = useState(false)
  const [setupPhase, setSetupPhase] = useState<'idle' | 'funding' | 'signing'>('idle')
  const [fundingAmount, setFundingAmount] = useState<bigint | null>(null)
  const [setupStop, setSetupStop] = useState<SetupStop | null>(null)
  const [confirmingOwner, setConfirmingOwner] = useState(false)
  const [signingCredential, setSigningCredential] = useState(false)
  // "Enter with address" with no credential stored for that wallet: the owner key to check the
  // passkey against, waiting for the user's click.
  const [entryCheck, setEntryCheck] = useState<{ wallet: Address; pubKeyX: bigint; pubKeyY: bigint } | null>(null)
  const submitUserOp = useSubmitUserOp()
  const [guardians, setGuardians] = useState<[string, string, string]>(['', '', ''])
  const [addressInput, setAddressInput] = useState('')
  const [addressFocused, setAddressInputFocused] = useState(false)
  const [selectedWalletType, setSelectedWalletType] = useState<'standard' | 'agent'>('standard')
  const [wcUri, setWcUri] = useState<string | null>(null)
  const [disclaimerModal, setDisclaimerModal] = useState<'general' | 'agentInline' | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    // Migration from an older generation, reusing the SAME passkey. The wallet address
    // derives from the public key, so keeping the key means the new address is knowable
    // in advance, identical on every network, and there is no second credential to back
    // up. Everything downstream — deploy, then the signed setGuardians — is the ordinary
    // creation path; only the key's origin differs, and no new passkey is registered.
    if (params.get('migrate') === '1') {
      // The network the old wallet lives on travels in the link: this effect runs before the
      // network provider has restored the saved one, so `network` may still be the default.
      let source = network
      try {
        const chain = Number(params.get('chain'))
        if (chain) { source = getNetwork(chain); setNetworkByChainId(chain) }
      } catch { /* unknown chain: keep the current one */ }
      (async () => {
        try {
          const stored = loadCredential()
          const oldWallet = (stored?.walletAddress || localStorage.getItem('bvcc_active_wallet')) as Address | null
          if (!oldWallet || !stored?.credentialId) throw new Error('No active wallet to migrate')

          const { createPublicClient } = await import('viem')
          const client = createPublicClient({ chain: source.viemChain, transport: rpcTransport(source) })
          const [qx, qy] = await client.readContract({
            address: oldWallet as Address, abi: BVCC_WALLET_ABI, functionName: 'signer',
          }) as readonly [`0x${string}`, `0x${string}`]

          const wType = await client.readContract({
            address: oldWallet as Address,
            abi: [{ type: 'function', name: 'walletType', inputs: [], outputs: [{ type: 'uint8' }], stateMutability: 'view' }],
            functionName: 'walletType',
          }).catch(() => 0)

          // Carry the existing guardians over so the user is not asked to invent them
          // again; they can still edit them on the confirm screen before signing.
          const g = await Promise.all([0n, 1n, 2n].map(i =>
            client.readContract({ address: oldWallet as Address, abi: BVCC_WALLET_ABI, functionName: 'guardians', args: [i] })
              .catch(() => null),
          )) as (string | null)[]

          // The key comes from the contract and the credential id from this browser, and nothing
          // here says they belong together. The confirm screen asks the passkey before it offers
          // the deploy.
          setRegData({
            pubKeyX: BigInt(qx), pubKeyY: BigInt(qy),
            credentialId: stored.credentialId, ownerConfirmed: false,
          })
          setSelectedWalletType(wType === 1 ? 'agent' : 'standard')
          // Una wallet cuyos guardianes nunca se registraron devuelve tres
          // direcciones cero, que son cadenas y por tanto "truthy": se daban por
          // buenas y la migración saltaba a confirmar con tres ceros dentro,
          // saltándose el paso —y la validación— del formulario. El
          // `setGuardians` de después revertiría con InvalidGuardian, ya con el
          // despliegue pagado.
          const puestos = g.every(x => x && x.toLowerCase() !== ZERO_ADDRESS)
          if (puestos) setGuardians([g[0]!, g[1]!, g[2]!])
          setStep(puestos ? 'confirm' : 'guardians')
        } catch (err) {
          setError(t('appshell.migrateReadFailed').replace('{reason}', failureSummary(err)))
          setStep('access')
        }
      })()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Wagmi hooks — deploy flow
  const { connect, connectors } = useConnect()
  const { address: connectedAddress, chainId: connectedChainId, connector: activeConnector } = useAccount()
  // Over WalletConnect a transaction request goes to another device and this page shows no
  // prompt at all, so "sending..." reads as the app hanging.
  const viaWalletConnect = activeConnector?.id === 'walletConnect'
  const { switchChain } = useSwitchChain()
  const {
    writeContract,
    data: deployTxHash,
    isPending: isDeploying,
    error: deployError,
    reset: resetDeploy,
  } = useWriteContract()
  const { isLoading: isTxConfirming, isSuccess: isTxConfirmed } =
    useWaitForTransactionReceipt({ hash: deployTxHash })
  const { sendTransactionAsync } = useSendTransaction()

  // La dirección que va a tener esta wallet: sale del par de claves, así que se
  // conoce antes de desplegar. Sirve para lo único que el contrato no puede
  // comprobar por su cuenta — que nadie se ponga a sí mismo de guardián.
  const [futureAddress, setFutureAddress] = useState<Address | null>(null)
  useEffect(() => {
    if (!regData) return
    let cancelled = false
    const resolver = selectedWalletType === 'agent'
      ? getAgentWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
      : getWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
    resolver
      .then(addr => { if (!cancelled) setFutureAddress(addr) })
      .catch(() => { /* sin ella se pierde un aviso, no el alta */ })
    return () => { cancelled = true }
  }, [regData, selectedWalletType, network.chainId]) // eslint-disable-line react-hooks/exhaustive-deps

  const guardianCheck = validateGuardians(guardians, {
    walletAddress: futureAddress,
    connectedAddress,
  })

  // What the wallet will need for its own first signature, shown on the confirm screen so
  // the second MetaMask prompt is expected rather than a surprise.
  const [prefundHint, setPrefundHint] = useState<bigint | null>(null)
  useEffect(() => {
    if (step !== 'confirm' || !regData) return
    let cancelled = false
    const resolver = selectedWalletType === 'agent'
      ? getAgentWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
      : getWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
    resolver
      .then(addr => getPrefundNeed(addr, network))
      .then(need => { if (!cancelled) setPrefundHint(need.missing) })
      .catch(() => { /* the deploy screen works fine without the hint */ })
    return () => { cancelled = true }
  }, [step, regData, selectedWalletType, network.chainId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-close the WalletConnect QR modal once an account connects
  const closeWcQr = useCallback(() => setWcUri(null), [])
  useConnectionEffect({ onConnect: closeWcQr })

  /// Registers guardians + credential in one passkey-signed self-call.
  async function registerRecovery(walletAddress: Address, credentialId: string) {
    const callData = encodeSetGuardians(
      network.contracts.walletVersion,
      guardians as [Address, Address, Address],
      credentialId,
    )
    await executeWithFaceId({
      network,
      walletAddress,
      credentialId,
      calls: [{ target: walletAddress, value: 0n, callData }],
      submitUserOp,
    })
  }

  /**
   * What the wallet still lacks. Right after a confirmed transfer a load-balanced RPC can
   * still answer from a node behind the receipt, so poll briefly instead of stopping someone
   * who has just paid. Null only when no read succeeded, and then nothing is known either way.
   */
  async function readPrefundNeed(walletAddress: Address, justFunded: boolean): Promise<PrefundNeed | null> {
    const attempts = justFunded ? 5 : 1
    let last: PrefundNeed | null = null
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await new Promise(resolve => setTimeout(resolve, 2000))
      try {
        last = await getPrefundNeed(walletAddress, network)
        if (last.available >= last.required) return last
      } catch { /* a failed read is not evidence of an empty wallet */ }
    }
    return last
  }

  /**
   * The half of creation that follows the deploy: leave the wallet able to pay for its own
   * signature, then register guardians and the credential with the passkey. Retry runs it
   * again from the top, so a transfer declined by mistake gets a second prompt and one sent
   * from elsewhere is simply found.
   */
  async function finishSetup(walletAddress: Address) {
    if (!regData) return
    setSetupStop(null)
    setError(null)
    setConfiguring(true)

    // setGuardians travels as a userOp and the EntryPoint charges the prefund to the account,
    // not to whoever relays it — so a wallet that was just created, holding nothing, fails
    // validation with AA21 before its call ever runs. Funding it here is what makes the second
    // step possible at all; it is the user's own money, in their own wallet.
    let transferError: unknown = null
    let transferConfirmed = false
    try {
      setSetupPhase('funding')
      setFundingAmount(null)
      const { missing } = await getPrefundNeed(walletAddress, network)
      if (missing > 0n) {
        setFundingAmount(missing)
        const hash = await sendTransactionAsync({
          to: walletAddress, value: missing, chainId: network.chainId,
          // An empty but explicit data field. Trust Wallet over WalletConnect answers a
          // value-only request with -32603 and never shows it, while the deploy — which
          // carries data — goes through the same session fine.
          data: '0x',
        })
        const client = createPublicClient({ chain: network.viemChain, transport: rpcTransport(network) })
        await client.waitForTransactionReceipt({ hash })
        transferConfirmed = true
      }
    } catch (err) {
      transferError = err
    }

    // Whether the transfer call returned says nothing about whether the wallet can pay. The
    // request may never have reached a phone over WalletConnect, the connected wallet may have
    // failed its own gas estimate before showing any prompt, or the funds may have arrived from
    // somewhere else. All of those end here, so check the balance rather than guess which one
    // happened — and do not ask for the passkey until it covers the signature. Going ahead
    // anyway is how wallets ended up deployed with no guardians.
    const need = await readPrefundNeed(walletAddress, transferConfirmed)
    if (need && need.available < need.required) {
      setConfiguring(false)
      setSetupPhase('idle')
      localStorage.setItem('bvcc_pending_guardians', JSON.stringify(guardians))
      setSetupStop({
        walletAddress,
        missing: need.missing,
        failure: transferError ? classifyTransferFailure(transferError) : null,
        detail: transferError ? failureSummary(transferError) : null,
      })
      return
    }

    try {
      setSetupPhase('signing')
      await registerRecovery(walletAddress, regData.credentialId)
      router.push('/wallet')
    } catch (err) {
      // The wallet exists and is the user's; only the recovery setup failed. Send them in
      // anyway rather than trapping them here: the wallet layout warns until guardians are set
      // and Settings picks the typed ones back up. The reason cannot be shown on this page,
      // which unmounts on the next line, so it travels with the navigation.
      setConfiguring(false)
      localStorage.setItem('bvcc_pending_guardians', JSON.stringify(guardians))
      try { sessionStorage.setItem('bvcc_setup_failure', failureSummary(err)) } catch { /* storage blocked */ }
      router.push('/wallet')
    }
  }

  function handleSkipSetup() {
    if (!setupStop) return
    try {
      sessionStorage.setItem('bvcc_setup_failure', t('appshell.setupStopSkipped')
        .replace('{amount}', formatEther(setupStop.missing))
        .replace('{symbol}', network.nativeToken.symbol))
    } catch { /* storage blocked */ }
    router.push('/wallet')
  }

  /** Migration only: prove the passkey on this device is the old wallet's owner, before any gas. */
  async function handleConfirmOwner() {
    if (!regData) return
    setError(null)
    setConfirmingOwner(true)
    try {
      // Discovery rather than the stored id: after a recovery that id names the replaced
      // passkey, and the one to use is whichever the contract's key actually verifies.
      const credentialId = await discoverCredentialId({ pubKeyX: regData.pubKeyX, pubKeyY: regData.pubKeyY })
      setRegData({ ...regData, credentialId, ownerConfirmed: true })
    } catch (err) {
      setError(err instanceof WrongPasskeyError
        ? t('appshell.migrateWrongPasskey')
        : t('appshell.migratePasskeyFailed').replace('{reason}', failureSummary(err)))
    } finally {
      setConfirmingOwner(false)
    }
  }

  // After tx confirmed: compute address, save credential, then register guardians and
  // the credential on-chain with the passkey. The wallet is deployed but unconfigured
  // until this second, signed step lands — which is exactly what makes the deployment
  // race harmless: whoever wins it cannot set the guardians.
  useEffect(() => {
    if (!isTxConfirmed || !regData) return
    const resolver = selectedWalletType === 'agent'
      ? getAgentWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
      : getWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
    resolver.then(walletAddress => {
      saveCredential(regData.credentialId, walletAddress)
      localStorage.setItem('bvcc_guardians', JSON.stringify(guardians))
      return finishSetup(walletAddress)
    })
  }, [isTxConfirmed]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCreateWallet() {
    setError(null)
    setLoading(true)
    try {
      const label = 'BVCC-' + Array.from(crypto.getRandomValues(new Uint8Array(3)))
        .map(b => b.toString(16).padStart(2, '0')).join('')
      const data = await registerWebAuthn(label)
      setRegData({ ...data, ownerConfirmed: true })
      setStep('network')
    } catch (err) {
      setError(err instanceof Error ? `${err.name}: ${err.message}` : t('appshell.accessCreateError'))
    } finally {
      setLoading(false)
    }
  }

  function requestCreateWallet() {
    if (typeof window !== 'undefined' && localStorage.getItem('bvcc_disclaimer_accepted') === 'true') {
      handleCreateWallet()
    } else {
      setDisclaimerModal('general')
    }
  }

  function enterWallet(wallet: Address) {
    // A credential stored for another wallet wins over the active address on the wallet
    // screens, so leaving it would open that other wallet instead of this one.
    // A corrupt entry goes too: it is worth nothing and would only shadow the next save.
    const stored = loadCredential()
    if (!stored || stored.walletAddress.toLowerCase() !== wallet.toLowerCase()) {
      localStorage.removeItem('bvcc_wallet_credential')
    }
    localStorage.setItem('bvcc_active_wallet', wallet)
    router.push('/wallet')
  }

  async function handleEnterAddress() {
    if (!isAddress(addressInput)) {
      setError(t('appshell.accessInvalidAddress'))
      return
    }
    setError(null)
    setEntryCheck(null)
    const wallet = addressInput as Address

    // The credential id is what every later signature narrows the passkey prompt to, so a
    // wrong one locks the owner out without saying why. One is kept only when it is known to
    // be this wallet's: already stored for it, or picked from the authenticator and checked
    // against the contract's signer. Nothing on-chain is taken instead: the factory event of a
    // pre-V4 wallet is written by whoever deployed it, and a V4 wallet's own CredentialSet is
    // left untouched by a guardian recovery, so after one it names the passkey that was replaced.
    const stored = loadCredential()

    // A BVCC Quantum Wallet has no passkey: its owner key is on the USB device, so it is
    // entered from the device's own screen, which checks the key against the wallet.
    try {
      const client = createPublicClient({ chain: network.viemChain, transport: rpcTransport(network) })
      const walletType = await client.readContract({ address: wallet, abi: QUANTUM_ACCOUNT_ABI, functionName: 'walletType' })
      if (walletType === QUANTUM_WALLET_TYPE) {
        router.push(`/quantum?wallet=${wallet}`)
        return
      }
    } catch { /* not deployed here, or not a BVCC wallet: the checks below decide */ }

    if (!stored?.credentialId || stored.walletAddress?.toLowerCase() !== wallet.toLowerCase()) {
      // The passkey is asked in a click of its own: reading the signer can outlast the user
      // gesture Safari wants for a WebAuthn prompt. Nothing in storage changes until the user
      // picks one of the two ways in.
      try {
        const client = createPublicClient({ chain: network.viemChain, transport: rpcTransport(network) })
        const [pubKeyX, pubKeyY] = await client.readContract({
          address: wallet, abi: BVCC_WALLET_ABI, functionName: 'signer',
        }) as readonly [`0x${string}`, `0x${string}`]
        setEntryCheck({ wallet, pubKeyX: BigInt(pubKeyX), pubKeyY: BigInt(pubKeyY) })
        return
      } catch { /* no signer to check against: enter with no stored credential */ }
    }
    enterWallet(wallet)
  }

  async function handleConfirmEntryPasskey() {
    if (!entryCheck) return
    setError(null)
    setConfirmingOwner(true)
    try {
      const credentialId = await discoverCredentialId({ pubKeyX: entryCheck.pubKeyX, pubKeyY: entryCheck.pubKeyY })
      saveCredential(credentialId, entryCheck.wallet)
      enterWallet(entryCheck.wallet)
    } catch (err) {
      setError(err instanceof WrongPasskeyError
        ? t('appshell.accessWrongPasskey')
        : t('appshell.accessPasskeyFailed').replace('{reason}', failureSummary(err)))
    } finally {
      setConfirmingOwner(false)
    }
  }

  function handleGuardiansNext() {
    if (guardianCheck.errorKey) { setError(t(guardianCheck.errorKey)); return }
    setError(null)
    resetDeploy()
    setStep('confirm')
  }

  async function handleDeploy() {
    if (!regData) return
    // Se vuelve a validar aquí porque a la pantalla de confirmación se puede
    // llegar sin pasar por el formulario (la migración entra directa) y porque
    // los guardianes se pueden editar en ella. Desplegar primero y descubrirlo
    // en el `setGuardians` de después deja el gas pagado y la wallet a medias.
    if (guardianCheck.errorKey) { setError(t(guardianCheck.errorKey)); return }
    // The confirm screen does not offer the deploy before this, but it is the check the whole
    // migration rests on, so it is enforced where the gas is spent.
    if (!regData.ownerConfirmed) { setError(t('appshell.migrateConfirmBody')); return }

    if (network.contracts.walletVersion >= 5) {
      // V5: the factory needs the passkey's signature over its own credential id, bound to
      // the address it will deploy. Guardians follow afterwards in a passkey-signed call.
      const factory = selectedWalletType === 'agent' ? network.contracts.agentFactory : network.contracts.factory
      if (!factory) return
      setError(null)
      setSigningCredential(true)
      try {
        const predicted = selectedWalletType === 'agent'
          ? await getAgentWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
          : await getWalletAddress(regData.pubKeyX, regData.pubKeyY, network)
        const { credential, credentialSig } = await signCredentialForWallet(predicted, regData.credentialId)
        writeContract({
          address: factory,
          abi: BVCC_WALLET_FACTORY_V5_ABI,
          functionName: 'createWallet',
          args: [toBytes32(regData.pubKeyX), toBytes32(regData.pubKeyY), credential, credentialSig],
          chainId: network.chainId,
        })
      } catch (err) {
        setError(t('appshell.migratePasskeyFailed').replace('{reason}', failureSummary(err)))
      } finally {
        setSigningCredential(false)
      }
      return
    }

    // V4: the factory only deploys. Guardians and the credential are registered
    // afterwards, in a passkey-signed self-call — a squatter who deploys someone else's
    // address is left with a shell it cannot configure.
    const args = [regData.pubKeyX, regData.pubKeyY] as const

    // Let MetaMask estimate the gas itself (its "network suggested" value). On
    // Arbitrum our own estimate for a ~21KB CREATE2 wallet deploy comes out too
    // low, so passing it as "site suggested" gas made the deploy run out of gas;
    // MetaMask's network estimate is reliable, so we no longer override it.
    if (selectedWalletType === 'agent') {
      if (!network.contracts.agentFactory) return
      writeContract({
        address: network.contracts.agentFactory,
        abi: BVCC_AGENT_WALLET_FACTORY_ABI,
        functionName: 'createWallet',
        args,
        chainId: network.chainId,
      })
    } else {
      if (!network.contracts.factory) return
      writeContract({
        address: network.contracts.factory,
        abi: BVCC_WALLET_FACTORY_ABI,
        functionName: 'createWallet',
        args,
        chainId: network.chainId,
      })
    }
  }

  const isOnCorrectNetwork = connectedChainId === network.chainId
  const isProcessing = isDeploying || isTxConfirming || signingCredential
  const injectedConnector = connectors.find(c => c.id === 'injected')
  const wcConnector = connectors.find(c => c.id === 'walletConnect')

  // ── Disclaimer modal (general + agent) ──────────────────────────────────────
  const disclaimerEl = disclaimerModal === 'general' ? (
    <DisclaimerModal
      title={t('disclaimer.genTitle')}
      intro={t('disclaimer.genIntro')}
      checkboxes={[
        t('disclaimer.genCb1'),
        t('disclaimer.genCb2'),
        t('disclaimer.genCb3'),
        t('disclaimer.genCb4'),
        t('disclaimer.genCb5'),
        t('disclaimer.genCb6'),
      ]}
      confirmLabel={t('disclaimer.confirm')}
      finalCheckboxLabel={t('disclaimer.genConfirmCheck')}
      linksLabel={t('legal.readMore')}
      links={[
        { label: t('legal.nav.terms'), href: '/legal/terms' },
        { label: t('legal.nav.risk'), href: '/legal/risk-disclosure' },
        { label: t('legal.nav.nonCustodial'), href: '/legal/non-custodial' },
        { label: t('legal.nav.swap'), href: '/legal/swap-fast' },
        { label: t('legal.nav.fees'), href: '/legal/fees' },
        { label: t('legal.nav.privacy'), href: '/legal/privacy' },
      ]}
      onClose={() => setDisclaimerModal(null)}
      onAccept={() => {
        localStorage.setItem('bvcc_disclaimer_accepted', 'true')
        setDisclaimerModal(null)
        handleCreateWallet()
      }}
    />
  ) : disclaimerModal === 'agentInline' ? (
    <DisclaimerModal
      title={t('disclaimer.agentTitle')}
      intro={t('disclaimer.agentIntro')}
      checkboxes={[
        t('disclaimer.agentCb1'),
        t('disclaimer.agentCb2'),
        t('disclaimer.agentCb3'),
        t('disclaimer.agentCb4'),
        t('disclaimer.agentCb5'),
      ]}
      confirmLabel={t('disclaimer.confirm')}
      finalCheckboxLabel={t('disclaimer.agentConfirmCheck')}
      linksLabel={t('legal.readMore')}
      links={[
        { label: t('legal.nav.agent'), href: '/legal/agent-wallet' },
        { label: t('legal.nav.risk'), href: '/legal/risk-disclosure' },
        { label: t('legal.nav.fees'), href: '/legal/fees' },
      ]}
      onClose={() => setDisclaimerModal(null)}
      onAccept={() => {
        localStorage.setItem('bvcc_agent_disclaimer_accepted', 'true')
        setDisclaimerModal(null)
        setStep('guardians')
      }}
    />
  ) : null

  // ── Network step ───────────────────────────────────────────────────────────
  if (step === 'network') {
    return (
      <div style={{ minHeight: '100vh', background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(212,175,55,0.10), transparent 58%), #06080f', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <style>{`* { box-sizing: border-box; } .network-card:hover { border-color: rgba(212,175,55,0.35) !important; }`}</style>
        <div style={{ width: '100%', maxWidth: '420px' }}>
          <StepHeader n={1} />
          <h1 style={{ fontSize: '22px', fontWeight: '600', color: C.text, margin: '0 0 6px', letterSpacing: '-0.02em' }}>
            {t('appshell.networkTitle')}
          </h1>
          <p style={{ fontSize: '13px', color: C.muted, margin: '0 0 24px', lineHeight: '1.6' }}>
            {t('appshell.networkSubtitle')}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
            {NETWORKS.map(n => {
              const available = !!(n.contracts.factory || n.contracts.agentFactory)
              const isSelected = n.chainId === network.chainId
              return (
                <button
                  key={n.chainId}
                  className={available ? 'network-card' : ''}
                  onClick={() => {
                    if (!available) return
                    setNetworkByChainId(n.chainId)
                    setStep('walletType')
                  }}
                  style={{
                    width: '100%', textAlign: 'left', padding: '14px 16px',
                    backgroundColor: C.card,
                    border: `1px solid ${isSelected ? C.goldBorder : C.border}`,
                    borderRadius: '8px',
                    cursor: available ? 'pointer' : 'not-allowed',
                    opacity: available ? 1 : 0.45,
                    transition: 'border-color 0.15s',
                    display: 'flex', alignItems: 'center', gap: '12px',
                  }}
                >
                  <Image src={n.logo} alt={n.name} width={24} height={24} unoptimized style={{ width: '24px', height: '24px', borderRadius: '50%', flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <span style={{ fontSize: '14px', fontWeight: isSelected ? '600' : '400', color: isSelected ? C.gold : C.text }}>
                      {n.name}
                    </span>
                    {n.isTestnet && (
                      <span style={{ marginLeft: '8px', fontSize: '10px', color: C.subtle, letterSpacing: '0.05em' }}>TESTNET</span>
                    )}
                  </div>
                  <span style={{
                    fontSize: '11px', color: available ? C.subtle : C.subtle,
                    letterSpacing: '0.05em', textTransform: 'uppercase',
                  }}>
                    {available ? (isSelected ? t('appshell.networkSelected') : '') : t('appshell.networkComingSoon')}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  if (step === 'walletType') {
    return (
      <div style={{ minHeight: '100vh', background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(212,175,55,0.10), transparent 58%), #06080f', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <style>{`* { box-sizing: border-box; } .wallet-type-card:hover { border-color: rgba(212,175,55,0.35) !important; }`}</style>
        <div style={{ width: '100%', maxWidth: '420px' }}>
          <StepHeader n={2} />
          <h1 style={{ fontSize: '22px', fontWeight: '600', color: C.text, margin: '0 0 6px', letterSpacing: '-0.02em' }}>
            {t('appshell.walletTypeTitle')}
          </h1>
          <p style={{ fontSize: '13px', color: C.muted, margin: '0 0 28px', lineHeight: '1.6' }}>
            {t('appshell.walletTypeSubtitle')}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '28px' }}>
            {/* Standard wallet card */}
            <button
              className="wallet-type-card"
              onClick={() => { setSelectedWalletType('standard'); setStep('guardians') }}
              style={{
                width: '100%', textAlign: 'left', padding: '20px',
                backgroundColor: C.card,
                border: `1px solid ${selectedWalletType === 'standard' ? C.goldBorder : C.border}`,
                borderRadius: '8px', cursor: 'pointer',
                transition: 'border-color 0.15s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                <span style={{ fontSize: '22px' }}>👤</span>
                <span style={{ fontSize: '15px', fontWeight: '600', color: C.text }}>{t('appshell.walletTypePersonalLabel')}</span>
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: C.muted, lineHeight: '1.5' }}>
                {t('appshell.walletTypePersonalBody')}
              </p>
            </button>

            {/* Agent wallet card — always selectable; network check is in confirm step */}
            <button
              className="wallet-type-card"
              onClick={() => {
                if (typeof window !== 'undefined' && localStorage.getItem('bvcc_agent_disclaimer_accepted') === 'true') {
                  setSelectedWalletType('agent'); setStep('guardians')
                } else {
                  setSelectedWalletType('agent'); setDisclaimerModal('agentInline')
                }
              }}
              style={{
                width: '100%', textAlign: 'left', padding: '20px',
                backgroundColor: C.card,
                border: `1px solid ${selectedWalletType === 'agent' ? C.goldBorder : C.border}`,
                borderRadius: '8px', cursor: 'pointer',
                transition: 'border-color 0.15s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                <span style={{ fontSize: '22px' }}>🤖</span>
                <span style={{ fontSize: '15px', fontWeight: '600', color: C.text }}>{t('appshell.walletTypeAgentLabel')}</span>
                {!network.contracts.agentFactory && (
                  <span style={{
                    marginLeft: 'auto', fontSize: '10px', fontWeight: '500',
                    color: C.subtle, letterSpacing: '0.06em', textTransform: 'uppercase',
                    padding: '3px 8px', border: `1px solid ${C.border}`, borderRadius: '4px',
                  }}>
                    {t('appshell.walletTypeAgentUnavailable')}
                  </span>
                )}
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: C.muted, lineHeight: '1.5' }}>
                {t('appshell.walletTypeAgentBody')}
              </p>
            </button>
          </div>
        </div>
        {disclaimerEl}
      </div>
    )
  }

  // ── Guardians step ─────────────────────────────────────────────────────────
  if (step === 'guardians') {
    return (
      <div style={{ minHeight: '100vh', background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(212,175,55,0.10), transparent 58%), #06080f', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <style>{`* { box-sizing: border-box; }`}</style>
        <div style={{ width: '100%', maxWidth: '420px' }}>
          <StepHeader n={3} />
          <h1 style={{ fontSize: '22px', fontWeight: '600', color: C.text, margin: '0 0 6px', letterSpacing: '-0.02em' }}>
            {t('appshell.guardiansTitle')}
          </h1>
          <p style={{ fontSize: '13px', color: C.muted, margin: '0 0 28px', lineHeight: '1.6' }}>
            {t('appshell.guardiansSubtitle')}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '24px' }}>
            {([0, 1, 2] as const).map(i => {
              const val = guardians[i]
              const filled = val.length > 0
              const valid = isAddress(val)
              return (
                <div key={i}>
                  <label style={{ fontSize: '11px', color: C.subtle, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', marginBottom: '6px' }}>
                    {t('appshell.guardianLabel')} {i + 1}
                  </label>
                  <input
                    type="text"
                    value={val}
                    onChange={e => {
                      const next: [string, string, string] = [...guardians] as [string, string, string]
                      next[i] = e.target.value
                      setGuardians(next)
                      setError(null)
                    }}
                    placeholder="0x..."
                    style={{
                      width: '100%', padding: '11px 14px',
                      backgroundColor: C.card,
                      border: `1px solid ${filled ? (valid ? 'rgba(104,211,145,0.35)' : 'rgba(252,129,129,0.35)') : C.border}`,
                      borderRadius: '6px', color: C.text,
                      fontSize: '13px', fontFamily: 'monospace',
                      outline: 'none', transition: 'border-color 0.15s',
                    }}
                  />
                </div>
              )
            })}
          </div>

          {error && <p style={{ fontSize: '12px', color: C.error, marginBottom: '16px' }}>{error}</p>}

          {/* El aviso sale mientras se escribe; el error, al pulsar. Poner a tu
              propia cuenta de guardián es legítimo, así que se avisa y ya. */}
          {!error && guardianCheck.warningKey && (
            <p style={{ fontSize: '11.5px', color: '#e6b800', marginBottom: '16px', lineHeight: '1.6' }}>
              ⚠ {t(guardianCheck.warningKey)}
            </p>
          )}

          <p style={{ fontSize: '11.5px', color: C.subtle, marginBottom: '16px', lineHeight: '1.6' }}>
            {t('appshell.guardiansEditableNote')}
          </p>

          <button
            onClick={handleGuardiansNext}
            disabled={guardians.some(g => g === '')}
            style={{
              width: '100%', padding: '13px',
              background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', boxShadow: '0 8px 26px -12px rgba(212,175,55,0.55)', border: 'none',
              borderRadius: '6px', color: '#000',
              fontSize: '14px', fontWeight: '600',
              cursor: guardians.some(g => g === '') ? 'not-allowed' : 'pointer',
              opacity: guardians.some(g => g === '') ? 0.45 : 1,
              transition: 'opacity 0.15s',
            }}
          >
            {t('appshell.guardianContinue')}
          </button>
        </div>
      </div>
    )
  }

  // ── Confirm + Deploy step ───────────────────────────────────────────────────
  if (step === 'confirm') {
    return (
      <div style={{ minHeight: '100vh', background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(212,175,55,0.10), transparent 58%), #06080f', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <style>{`* { box-sizing: border-box; }`}</style>
        <div style={{ width: '100%', maxWidth: '420px' }}>
          <StepHeader n={4} />
          <h1 style={{ fontSize: '22px', fontWeight: '600', color: C.text, margin: '0 0 6px', letterSpacing: '-0.02em' }}>
            {t('appshell.confirmTitle')}
          </h1>
          <p style={{ fontSize: '13px', color: C.muted, margin: '0 0 28px', lineHeight: '1.6' }}>
            {t('appshell.confirmSubtitle')}
          </p>

          {/* Summary card */}
          <div style={{ backgroundColor: C.card, border: `1px solid ${C.border}`, borderRadius: '8px', overflow: 'hidden', marginBottom: '16px' }}>
            <Row label={t('appshell.confirmRowAuth')} value={regData?.ownerConfirmed === false
              ? <span style={{ color: C.warn, fontWeight: 500 }}>{t('appshell.confirmRowAuthPending')}</span>
              : <span style={{ color: C.success, fontWeight: 500 }}>{t('appshell.confirmRowAuthValue')}</span>} />
            <div style={{ height: '1px', backgroundColor: C.border }} />
            <Row label={t('appshell.confirmRowType')} value={selectedWalletType === 'agent' ? t('appshell.confirmRowTypeAgent') : t('appshell.confirmRowTypePersonal')} />
            <div style={{ height: '1px', backgroundColor: C.border }} />
            <Row label={t('appshell.confirmRowNetwork')} value={network.shortName} />
            <div style={{ height: '1px', backgroundColor: C.border }} />
            <Row label={t('appshell.confirmRowAddress')} value={<span style={{ color: C.muted }}>{t('appshell.confirmRowAddressValue')}</span>} />
            <div style={{ height: '1px', backgroundColor: C.border }} />
            <div style={{ padding: '14px 16px' }}>
              <p style={{ fontSize: '11px', color: C.subtle, letterSpacing: '0.06em', textTransform: 'uppercase', margin: '0 0 10px' }}>{t('appshell.confirmGuardians')}</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {guardians.map((g, i) => (
                  <p key={i} style={{ margin: 0, fontSize: '12px', fontFamily: 'monospace', color: C.muted }}>
                    {i + 1}. {shortAddr(g)}
                  </p>
                ))}
              </div>
            </div>
          </div>

          <div style={{ padding: '10px 14px', backgroundColor: C.goldDim, border: `1px solid ${C.goldBorder}`, borderRadius: '6px', marginBottom: '20px' }}>
            <p style={{ margin: 0, fontSize: '12px', color: C.muted, lineHeight: '1.5' }}>
              {t('appshell.confirmFeeNote')} <span style={{ color: C.gold }}>{selectedWalletType === 'agent' ? '0.15%' : '0.05%'}</span> {t('appshell.confirmFeeAuto')}
            </p>
          </div>

          {/* Connected wallet status */}
          {connectedAddress && (
            <div style={{ padding: '10px 14px', backgroundColor: 'rgba(104,211,145,0.06)', border: '1px solid rgba(104,211,145,0.2)', borderRadius: '6px', marginBottom: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '12px', color: C.muted }}>
                {t('appshell.confirmConnected')} <span style={{ fontFamily: 'monospace', color: C.success }}>{shortAddr(connectedAddress)}</span>
              </span>
              {!isOnCorrectNetwork && (
                <span style={{ fontSize: '11px', color: C.error }}>{t('appshell.confirmWrongNetwork')}</span>
              )}
            </div>
          )}

          {/* Deploy tx hash */}
          {deployTxHash && (
            <div style={{ padding: '10px 14px', backgroundColor: C.goldDim, border: `1px solid ${C.goldBorder}`, borderRadius: '6px', marginBottom: '14px' }}>
              <p style={{ margin: 0, fontSize: '11px', color: C.muted }}>
                {t('appshell.confirmTxLabel')} <span style={{ fontFamily: 'monospace', color: C.gold }}>{shortAddr(deployTxHash)}</span>
                {isTxConfirming && <span style={{ color: C.subtle }}> {t('appshell.confirmTxConfirming')}</span>}
                {isTxConfirmed && <span style={{ color: C.success }}> {t('appshell.confirmTxConfirmed')}</span>}
              </p>
            </div>
          )}

          {/* Error */}
          {(error || deployError) && (
            <p style={{ fontSize: '12px', color: C.error, marginBottom: '14px' }}>
              {error || deployError?.message?.split('\n')[0]}
            </p>
          )}

          {/* Action buttons */}
          {regData && !regData.ownerConfirmed ? (
            // Migration: nothing to connect or deploy until the passkey is proven to be the owner.
            <div style={{ padding: '14px 16px', backgroundColor: C.goldDim, border: `1px solid ${C.goldBorder}`, borderRadius: '6px' }}>
              <p style={{ margin: '0 0 12px', fontSize: '12px', color: C.muted, lineHeight: 1.6 }}>
                {t('appshell.migrateConfirmBody')}
              </p>
              <button
                onClick={handleConfirmOwner}
                disabled={confirmingOwner}
                style={{
                  width: '100%', padding: '13px',
                  background: confirmingOwner ? 'rgba(212,175,55,0.7)' : 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)',
                  border: 'none', borderRadius: '6px', color: '#000',
                  fontSize: '14px', fontWeight: '600', cursor: confirmingOwner ? 'wait' : 'pointer',
                }}
              >
                {confirmingOwner ? t('appshell.passkeyConfirming') : t('appshell.passkeyConfirmBtn')}
              </button>
            </div>
          ) : !connectedAddress ? (
            // Not connected: show connector options
            <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {injectedConnector && (
                <button
                  onClick={() => connect({ connector: injectedConnector })}
                  style={{
                    width: '100%', padding: '13px',
                    background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', boxShadow: '0 8px 26px -12px rgba(212,175,55,0.55)', border: 'none',
                    borderRadius: '6px', color: '#000',
                    fontSize: '14px', fontWeight: '600', cursor: 'pointer',
                  }}
                >
                  {t('appshell.confirmConnectMetaMask')}
                </button>
              )}
              {wcConnector && (
                <button
                  onClick={() => {
                    // walletConnect connector runs with showQrModal:false, so we
                    // render our own QR from the display_uri event.
                    const handler = (msg: { type: string; data?: unknown }) => {
                      if (msg.type === 'display_uri') {
                        setWcUri(msg.data as string)
                        wcConnector.emitter.off('message', handler)
                      }
                    }
                    wcConnector.emitter.on('message', handler)
                    connect({ connector: wcConnector })
                  }}
                  style={{
                    width: '100%', padding: '13px',
                    backgroundColor: 'transparent',
                    border: `1px solid ${C.border}`,
                    borderRadius: '6px', color: C.muted,
                    fontSize: '14px', fontWeight: '400', cursor: 'pointer',
                  }}
                >
                  {t('appshell.confirmConnectWalletConnect')}
                </button>
              )}
            </div>

            {/* WalletConnect QR modal */}
            {wcUri && (
              <div
                onClick={() => setWcUri(null)}
                style={{
                  position: 'fixed', inset: 0, zIndex: 1000,
                  backgroundColor: 'rgba(0,0,0,0.75)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <div
                  onClick={e => e.stopPropagation()}
                  style={{
                    backgroundColor: '#0d1117',
                    border: '1px solid rgba(212,175,55,0.2)',
                    borderRadius: '14px',
                    padding: '28px 28px 24px',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px',
                    maxWidth: '340px', width: '90%',
                  }}
                >
                  <p style={{ margin: 0, fontSize: '15px', fontWeight: '600', color: C.text }}>{t('connect.wcScanTitle')}</p>
                  <div style={{ backgroundColor: '#fff', padding: '12px', borderRadius: '8px' }}>
                    <QRCodeSVG value={wcUri} size={220} />
                  </div>
                  <p style={{ margin: 0, fontSize: '11px', color: C.subtle, textAlign: 'center' }}>
                    {t('connect.wcScanHint')}
                  </p>
                  <button
                    onClick={() => { navigator.clipboard.writeText(wcUri) }}
                    style={{
                      padding: '7px 16px', borderRadius: '6px',
                      border: '1px solid rgba(212,175,55,0.3)',
                      background: 'transparent', color: C.gold,
                      fontSize: '12px', cursor: 'pointer',
                    }}
                  >
                    {t('connect.wcCopyUri')}
                  </button>
                  <button
                    onClick={() => setWcUri(null)}
                    style={{ background: 'none', border: 'none', color: C.subtle, fontSize: '12px', cursor: 'pointer' }}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </div>
            )}
            </>
          ) : !isOnCorrectNetwork ? (
            // Wrong network
            <button
              onClick={() => switchChain({ chainId: network.chainId })}
              style={{
                width: '100%', padding: '13px',
                background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', boxShadow: '0 8px 26px -12px rgba(212,175,55,0.55)', border: 'none',
                borderRadius: '6px', color: '#000',
                fontSize: '14px', fontWeight: '600', cursor: 'pointer',
              }}
            >
              {t('appshell.confirmSwitchNetwork')} {network.shortName}
            </button>
          ) : selectedWalletType === 'agent' && !network.contracts.agentFactory ? (
            // Agent wallet selected but factory not deployed on this network
            <div style={{ padding: '14px 16px', backgroundColor: 'rgba(252,129,129,0.06)', border: '1px solid rgba(252,129,129,0.2)', borderRadius: '6px', textAlign: 'center' }}>
              <p style={{ margin: '0 0 4px', fontSize: '13px', color: C.error }}>{t('appshell.confirmAgentFactoryMissing')} {network.shortName}</p>
              <p style={{ margin: 0, fontSize: '12px', color: C.muted }}>{t('appshell.confirmAgentFactoryHint')}</p>
            </div>
          ) : (
            // Connected + right network: deploy
            <button
              onClick={handleDeploy}
              disabled={isProcessing || isTxConfirmed}
              style={{
                width: '100%', padding: '13px',
                background: isProcessing ? 'rgba(212,175,55,0.7)' : 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)',
                boxShadow: isProcessing ? 'none' : '0 8px 26px -12px rgba(212,175,55,0.55)',
                border: 'none', borderRadius: '6px',
                color: '#000', fontSize: '14px', fontWeight: '600',
                cursor: isProcessing ? 'wait' : 'pointer',
                transition: 'opacity 0.15s',
              }}
            >
              {isTxConfirming ? t('appshell.confirmConfirmingBtn') : isDeploying ? t('appshell.confirmDeployingBtn') : isTxConfirmed ? t('appshell.confirmDeployedBtn') : t('appshell.confirmDeployBtn')}
            </button>
          )}

          {setupStop ? (
            <div style={{ marginTop: '14px', padding: '14px 16px', backgroundColor: 'rgba(230,184,0,0.06)', border: '1px solid rgba(230,184,0,0.3)', borderRadius: '8px' }}>
              <p style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 600, color: C.warn, lineHeight: 1.45 }}>
                {t('appshell.setupStopTitle')}
              </p>
              <p style={{ margin: '0 0 10px', fontSize: '12px', color: C.muted, lineHeight: 1.6 }}>
                {t('appshell.setupStopBody')
                  .replace('{amount}', formatEther(setupStop.missing))
                  .replace('{symbol}', network.nativeToken.symbol)}
              </p>
              <p style={{ margin: '0 0 4px', fontSize: '11px', color: C.subtle, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                {t('appshell.setupStopAddress')}
              </p>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: '11.5px', fontFamily: 'monospace', color: C.text, wordBreak: 'break-all' }}>
                  {setupStop.walletAddress}
                </span>
                <button
                  onClick={() => { navigator.clipboard.writeText(setupStop.walletAddress) }}
                  style={{ padding: '5px 10px', borderRadius: '5px', border: `1px solid ${C.goldBorder}`, background: 'transparent', color: C.gold, fontSize: '11px', cursor: 'pointer', flexShrink: 0 }}
                >
                  {t('common.copy')}
                </button>
              </div>
              <p style={{ margin: '0 0 12px', fontSize: '11.5px', color: setupStop.failure ? C.error : C.muted, lineHeight: 1.6, wordBreak: 'break-word' }}>
                {setupStop.failure === 'rejected' ? t('appshell.setupStopRejected')
                  : setupStop.failure === 'insufficientFunds' ? t('appshell.setupStopNoFunds').replace('{symbol}', network.nativeToken.symbol)
                  : setupStop.failure === 'other' ? t('appshell.setupStopOther').replace('{detail}', setupStop.detail ?? '')
                  : t('appshell.setupStopNotArrived')}
              </p>
              <button
                onClick={() => finishSetup(setupStop.walletAddress)}
                style={{
                  width: '100%', padding: '11px',
                  background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', border: 'none',
                  borderRadius: '6px', color: '#000', fontSize: '13px', fontWeight: '600', cursor: 'pointer',
                }}
              >
                {t('appshell.setupStopRetry')}
              </button>
              <button
                onClick={handleSkipSetup}
                style={{ width: '100%', padding: '9px', marginTop: '6px', background: 'transparent', border: 'none', color: C.subtle, fontSize: '12px', cursor: 'pointer' }}
              >
                {t('appshell.setupStopSkip')}
              </button>
            </div>
          ) : configuring ? (
            <p style={{ margin: '10px 0 0', fontSize: '12px', color: C.gold, lineHeight: 1.6, textAlign: 'center' }}>
              {setupPhase !== 'funding' ? t('appshell.confirmSigningStep')
                : fundingAmount === null ? t('appshell.confirmFundingChecking')
                : t(viaWalletConnect ? 'appshell.confirmFundingStepWc' : 'appshell.confirmFundingStep')
                  .replace('{amount}', formatEther(fundingAmount))
                  .replace('{symbol}', network.nativeToken.symbol)}
            </p>
          ) : prefundHint !== null && prefundHint > 0n && (
            <p style={{ margin: '10px 0 0', fontSize: '11.5px', color: C.muted, lineHeight: 1.6, textAlign: 'center' }}>
              {t('appshell.confirmTwoTxNotice')
                .replace('{amount}', formatEther(prefundHint))
                .replace('{symbol}', network.nativeToken.symbol)}
            </p>
          )}

          {/* Once the wallet is deployed, going back would reset the deploy and offer to pay
              for it a second time. */}
          {!isTxConfirmed && (
            <button
              onClick={() => setStep('guardians')}
              style={{ width: '100%', padding: '11px', marginTop: '8px', background: 'transparent', border: 'none', color: C.subtle, fontSize: '13px', cursor: 'pointer' }}
            >
              {t('appshell.confirmBackBtn')}
            </button>
          )}
        </div>
      </div>
    )
  }

  // ── Marketing landing (vista pública por defecto) ───────────────────────────
  if (step === 'landing') {
    return (
      <>
        <MarketingLanding
          onCreate={requestCreateWallet}
          onAccess={() => { setError(null); setStep('access') }}
          onRecover={() => router.push('/recover')}
          onDirectAccess={() => router.push('/wallet')}
          walletExists={walletExists}
          loading={loading}
          error={error}
        />
        {disclaimerEl}
      </>
    )
  }

  // ── Access (entrar / crear / recuperar) ─────────────────────────────────────
  const addrValid = isAddress(addressInput)

  return (
    <div style={{ minHeight: '100vh', background: 'radial-gradient(ellipse 85% 55% at 72% -12%, rgba(212,175,55,0.11), transparent 58%), #06080f' }}>
      <style>{`
        * { box-sizing: border-box; }
        input:focus { outline: none; }
        .btn-gold:hover { opacity: 0.88; }
        .btn-outline:hover { border-color: rgba(255,255,255,0.18) !important; }
        .btn-ghost:hover { background: rgba(255,255,255,0.03) !important; }
        .btn-direct:hover { background: rgba(212,175,55,0.12) !important; }
        .acc-wrap { max-width: 1240px; margin: 0 auto; padding: 36px 32px 56px; }
        .acc-top { max-width: 520px; margin: 0 auto 44px; }
        .acc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
        .acc-card { position: relative; overflow: hidden; display: grid; grid-template-columns: 1.1fr 1fr; gap: 22px 26px; align-items: center; align-content: start;
          padding: 34px 32px; background: rgba(13,17,23,0.72); border: 1px solid rgba(255,255,255,0.07); border-radius: 16px; }
        .acc-card::before { content: ''; position: absolute; inset: 0; opacity: 0.03; pointer-events: none;
          background-image: linear-gradient(rgba(212,175,55,0.8) 1px, transparent 1px), linear-gradient(90deg, rgba(212,175,55,0.8) 1px, transparent 1px);
          background-size: 40px 40px; }
        .acc-card > * { position: relative; }
        .acc-actions { display: flex; flex-direction: column; justify-content: center; }
        .acc-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 22px; min-height: 150px; }
        .acc-board { width: 58%; max-width: 270px; height: auto; display: block; flex-shrink: 0; margin: 0 0 0 -6px; filter: drop-shadow(0 18px 24px rgba(0,0,0,0.55)); }
        .acc-board-small { width: 70%; max-width: 170px; height: auto; display: block; margin: 16px auto 0; filter: drop-shadow(0 12px 18px rgba(0,0,0,0.5)); }
        @media (max-width: 1100px) { .acc-grid { grid-template-columns: 1fr; } }
        @media (max-width: 640px) {
          .acc-wrap { padding: 24px 18px 40px; }
          .acc-card { grid-template-columns: 1fr; padding: 26px 22px; }
          .acc-head { flex-wrap: wrap; gap: 16px; min-height: 0; }
        }
      `}</style>

      <div className="acc-wrap">
        {/* Top, centred: enter an existing wallet by its address */}
        <div className="acc-top">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
                <button
                  onClick={() => { setError(null); setStep('landing') }}
                  className="btn-ghost"
                  style={{
                    background: 'transparent', border: 'none', color: C.muted,
                    fontSize: '12px', cursor: 'pointer', padding: '4px 0',
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                  }}
                >
                  {t('appshell.accessBackToHome')}
                </button>
                <LanguageSwitcher />
              </div>
              <h1 style={{ fontSize: '20px', fontWeight: '600', color: C.text, margin: '0 0 6px', letterSpacing: '-0.02em' }}>
                {t('appshell.accessTitle')}
              </h1>
              <p style={{ fontSize: '13px', color: C.muted, margin: '0 0 28px' }}>
                {t('appshell.accessSubtitle')}
              </p>

              {/* Address input */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ fontSize: '11px', color: C.subtle, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', marginBottom: '7px' }}>
                  {t('appshell.accessContractLabel')}
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={addressInput}
                    onChange={e => { setAddressInput(e.target.value); setError(null); setEntryCheck(null) }}
                    onFocus={() => setAddressInputFocused(true)}
                    onBlur={() => setAddressInputFocused(false)}
                    onKeyDown={e => e.key === 'Enter' && handleEnterAddress()}
                    placeholder="0x..."
                    style={{
                      flex: 1, padding: '11px 14px',
                      backgroundColor: C.card,
                      border: `1px solid ${
                        addressInput.length > 0
                          ? addrValid ? 'rgba(104,211,145,0.35)' : 'rgba(252,129,129,0.25)'
                          : addressFocused ? C.borderFocus : C.border
                      }`,
                      borderRadius: '9px', color: C.text,
                      fontSize: '13px', fontFamily: 'monospace',
                      transition: 'border-color 0.15s',
                    }}
                  />
                  <button
                    onClick={handleEnterAddress}
                    disabled={!addrValid}
                    className="btn-gold"
                    style={{
                      padding: '11px 18px', background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)',
                      border: 'none', borderRadius: '9px',
                      color: '#1a1505', fontSize: '13px', fontWeight: '700',
                      cursor: addrValid ? 'pointer' : 'not-allowed',
                      opacity: addrValid ? 1 : 0.4,
                      boxShadow: addrValid ? '0 6px 20px -10px rgba(212,175,55,0.6)' : 'none',
                      transition: 'opacity 0.15s', flexShrink: 0,
                    }}
                  >
                    {t('appshell.accessEnterBtn')}
                  </button>
                </div>
                {addressInput.length > 6 && !addrValid && (
                  <p style={{ fontSize: '11px', color: C.error, margin: '5px 0 0' }}>{t('appshell.accessInvalidAddress')}</p>
                )}
              </div>

              {entryCheck && (
                <div style={{ marginBottom: '16px', padding: '12px 14px', backgroundColor: C.goldDim, border: `1px solid ${C.goldBorder}`, borderRadius: '6px' }}>
                  <p style={{ margin: '0 0 10px', fontSize: '12px', color: C.muted, lineHeight: 1.6 }}>
                    {t('appshell.accessVerifyBody')}
                  </p>
                  <button
                    onClick={handleConfirmEntryPasskey}
                    disabled={confirmingOwner}
                    className="btn-gold"
                    style={{
                      width: '100%', padding: '11px', background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)',
                      border: 'none', borderRadius: '8px', color: '#1a1505', fontSize: '13px', fontWeight: '700',
                      cursor: confirmingOwner ? 'wait' : 'pointer', opacity: confirmingOwner ? 0.7 : 1,
                    }}
                  >
                    {confirmingOwner ? t('appshell.passkeyConfirming') : t('appshell.passkeyConfirmBtn')}
                  </button>
                  <button
                    onClick={() => enterWallet(entryCheck.wallet)}
                    disabled={confirmingOwner}
                    style={{ width: '100%', padding: '8px', marginTop: '4px', background: 'transparent', border: 'none', color: C.subtle, fontSize: '12px', cursor: 'pointer' }}
                  >
                    {t('appshell.accessVerifySkip')}
                  </button>
                  {/* The browser cannot tell "no passkey for this site" from a cancel, so the way out
                      for an owner whose passkey predates the scoping is shown to everyone, as a condition. */}
                  <p style={{ margin: '8px 0 0', fontSize: '11.5px', color: C.subtle, lineHeight: 1.5 }}>
                    {t('appshell.accessOldPasskeyHint')}{' '}
                    <a href="/docs/recovery" style={{ color: C.gold, textDecoration: 'none', whiteSpace: 'nowrap' }}>
                      {t('appshell.accessOldPasskeyLink')}
                    </a>
                  </p>
                </div>
              )}

              {/* Wallet saved on device badge */}
              {walletExists && (
                <div style={{ marginBottom: '16px', padding: '10px 14px', backgroundColor: C.goldDim, border: `1px solid ${C.goldBorder}`, borderRadius: '6px' }}>
                  <p style={{ margin: '0 0 8px', fontSize: '12px', color: C.gold }}>{t('appshell.accessWalletSaved')}</p>
                  <button
                    onClick={() => router.push('/wallet')}
                    className="btn-direct"
                    style={{
                      padding: '7px 14px', backgroundColor: 'transparent',
                      border: `1px solid ${C.goldBorder}`, borderRadius: '5px',
                      color: C.gold, fontSize: '12px', fontWeight: '500',
                      cursor: 'pointer', transition: 'background 0.15s',
                    }}
                  >
                    {t('appshell.accessDirectBtn')}
                  </button>
                </div>
              )}
              {error && <p style={{ fontSize: '12px', color: C.error, margin: '14px 0 0', textAlign: 'center' }}>{error}</p>}
        </div>

        <div className="acc-grid">
          {/* BVCC Wallet (passkey): create or recover */}
          <section className="acc-card">
            <div className="acc-head">
              <Image src="/bvcc_wallet.png" alt="BVCC Wallet" width={1254} height={1254} sizes="150px" style={{ height: '150px', width: 'auto', objectFit: 'contain', display: 'block', flexShrink: 0 }} />
              <PasskeyMethods label={t('appshell.accessPasskeys')} />
            </div>
            <div>
              <h2 style={{ fontSize: '24px', fontWeight: '300', color: C.text, margin: '0 0 12px', lineHeight: '1.25', letterSpacing: '-0.025em' }}>
                {t('appshell.accessHeroTitle1')}<br />
                <span style={{ fontWeight: '700', background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextFillColor: 'transparent' }}>{t('appshell.accessHeroTitle2')}</span><br />
                {t('appshell.accessHeroTitle3')}
              </h2>
              <p style={{ fontSize: '13.5px', color: C.muted, margin: '0 0 22px', lineHeight: '1.65' }}>
                {t('appshell.accessHeroDesc')}
              </p>
              <AccessFeatures items={[t('appshell.accessFeature1'), t('appshell.accessFeature2'), t('appshell.accessFeature3')]} />
            </div>
            <div className="acc-actions">
              {/* Create wallet */}
              <button
                onClick={requestCreateWallet}
                disabled={loading}
                className="btn-gold"
                style={{
                  width: '100%', padding: '13px',
                  background: loading ? 'rgba(212,175,55,0.7)' : 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)',
                  border: 'none', borderRadius: '10px',
                  color: '#1a1505', fontSize: '14px', fontWeight: '700',
                  cursor: loading ? 'wait' : 'pointer',
                  boxShadow: loading ? 'none' : '0 8px 26px -10px rgba(212,175,55,0.55)',
                  transition: 'opacity 0.15s', marginBottom: '10px',
                }}
              >
                {loading ? t('appshell.accessWaitingBiometrics') : t('appshell.accessCreateBtn')}
              </button>

              {/* Recover */}
              <button
                onClick={() => router.push('/recover')}
                className="btn-outline"
                style={{
                  width: '100%', padding: '13px',
                  backgroundColor: 'transparent',
                  border: `1px solid ${C.border}`,
                  borderRadius: '10px', color: C.muted,
                  fontSize: '14px', fontWeight: '400',
                  cursor: 'pointer', transition: 'border-color 0.15s',
                }}
              >
                {t('appshell.accessRecoverBtn')}
              </button>
            </div>
          </section>

          {/* BVCC Quantum Wallet: the owner key lives on a USB hardware wallet (ML-DSA-65) */}
          <section className="acc-card">
            <div className="acc-head">
              <Image className="acc-board" src="/quantum-device/s3-logo.webp" alt="BVCC Quantum Wallet on the ESP32-S3 3.5-inch board" width={1100} height={721} sizes="300px" loading="eager" />
              <BuildItYourself
                title={t('appshell.accessQuantumBuild')}
                body={t('appshell.accessQuantumBuildDesc')}
                docs={t('appshell.accessQuantumDocs')}
              />
            </div>
            <div>
              <h2 style={{ fontSize: '24px', fontWeight: '300', color: C.text, margin: '0 0 12px', lineHeight: '1.25', letterSpacing: '-0.025em' }}>
                {t('appshell.accessQuantumTitle1')}<br />
                <span style={{ fontWeight: '700', background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextFillColor: 'transparent' }}>{t('appshell.accessQuantumTitle2')}</span><br />
                {t('appshell.accessQuantumTitle3')}
              </h2>
              <p style={{ fontSize: '13.5px', color: C.muted, margin: '0 0 22px', lineHeight: '1.65' }}>
                {t('appshell.accessQuantumDesc')}
              </p>
              <AccessFeatures items={[t('appshell.accessQuantumFeature1'), t('appshell.accessQuantumFeature2'), t('appshell.accessQuantumFeature3')]} />
            </div>
            <div className="acc-actions">
              <button
                onClick={() => router.push('/quantum')}
                className="btn-gold"
                style={{
                  width: '100%', padding: '13px 10px', whiteSpace: 'nowrap',
                  background: 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)',
                  border: 'none', borderRadius: '10px',
                  color: '#1a1505', fontSize: '14px', fontWeight: '700',
                  cursor: 'pointer', boxShadow: '0 8px 26px -10px rgba(212,175,55,0.55)',
                  transition: 'opacity 0.15s',
                }}
              >
                {t('appshell.accessQuantumBtn')}
              </button>
              <p style={{ margin: '10px 0 0', fontSize: '11.5px', color: C.subtle, textAlign: 'center' }}>{t('quantum.accessHint')} · USB</p>
              <Image className="acc-board-small" src="/quantum-device/board-logo.webp" alt="BVCC Quantum Wallet on the 2.8-inch board" width={1100} height={558} sizes="180px" />
            </div>
          </section>
        </div>
      </div>
      {disclaimerEl}
    </div>
  )
}

/** Passkeys and the authenticators that hold them (generic icons, named; no third-party logos). */
function PasskeyMethods({ label }: { label: string }) {
  const icon = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const methods: [string, React.ReactNode][] = [
    ['Face ID', <svg key="f" {...icon} aria-hidden><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M9 9v1.5M15 9v1.5M12 9v3.5h-1M9 15.5c1.7 1.3 4.3 1.3 6 0" /></svg>],
    ['YubiKey', <svg key="y" {...icon} aria-hidden><path d="M9 2h6v6H9z" /><rect x="6" y="8" width="12" height="14" rx="3" /><circle cx="12" cy="15" r="2.5" /></svg>],
    ['Windows Hello', <svg key="w" {...icon} aria-hidden><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></svg>],
    ['Android', <svg key="a" {...icon} aria-hidden><path d="M7.5 6.6A6 6 0 0 1 18 10.5c0 1.4-.1 2.8-.4 4.1M6 10.5c0 1.6-.4 3-1 4.3M9 10.7A3 3 0 0 1 15 11c0 2.6-.6 5-1.7 7M12 11.5c0 3-1 5.5-2.5 7.5" /></svg>],
  ]
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: C.gold }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="9" cy="7" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6 1.2 0 2.3.3 3.2.9" />
          <circle cx="17.5" cy="12.5" r="2.5" /><path d="M17.5 15v6M17.5 18.5h2M17.5 20.5h1.5" />
        </svg>
        <span style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.02em' }}>{label}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, max-content)', gap: '8px 10px' }}>
        {methods.map(([name, svg]) => (
          <span key={name} style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '6px 10px 6px 8px', fontSize: '12px', color: C.muted, border: `1px solid ${C.border}`, borderRadius: '8px', whiteSpace: 'nowrap' }}>
            {svg}{name}
          </span>
        ))}
      </div>
    </div>
  )
}

/** "Build it yourself", with a link to the documentation (which links the build guide). */
function BuildItYourself({ title, body, docs }: { title: string; body: string; docs: string }) {
  const link: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 10px', fontSize: '12px', color: C.muted, border: `1px solid ${C.border}`, borderRadius: '8px', textDecoration: 'none', whiteSpace: 'nowrap' }
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', color: C.gold }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />
        </svg>
        <span style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.02em' }}>{title}</span>
      </div>
      <p style={{ margin: '0 0 12px', fontSize: '12px', color: C.subtle, lineHeight: 1.5 }}>{body}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <a href="/docs/quantum" style={link}>{docs} →</a>
      </div>
    </div>
  )
}

/** The bullet list of an access card. */
function AccessFeatures({ items }: { items: string[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
      {items.map(f => (
        <div key={f} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ width: '4px', height: '4px', borderRadius: '50%', backgroundColor: C.gold, flexShrink: 0 }} />
          <span style={{ fontSize: '13px', color: C.muted }}>{f}</span>
        </div>
      ))}
    </div>
  )
}

function StepHeader({ n }: { n: number }) {
  const { t } = useI18n()
  return (
    <div style={{ marginBottom: '26px', textAlign: 'center' }}>
      <Image
        src="/bvcc_wallet.png"
        alt="BVCC Wallet"
        width={1254}
        height={1254}
        sizes="120px"
        style={{ height: '120px', width: 'auto', objectFit: 'contain', display: 'block', margin: '0 auto 22px' }}
      />
      <div style={{ display: 'flex', gap: '5px', marginBottom: '10px' }}>
        {[1, 2, 3, 4].map(i => (
          <span
            key={i}
            style={{
              flex: 1,
              height: '3px',
              borderRadius: '2px',
              background: i <= n ? 'linear-gradient(115deg,#f5d76e,#d4af37,#ecc84a)' : 'rgba(255,255,255,0.08)',
            }}
          />
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
        <span style={{ fontSize: '11px', color: '#8892a4', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          {t('appshell.stepOf')} {n} {t('appshell.stepOfTotal')}
        </span>
        <LanguageSwitcher />
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
      <span style={{ fontSize: '12px', color: '#4a5568', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
      <span style={{ fontSize: '13px', color: '#f0f4f8' }}>{value}</span>
    </div>
  )
}
