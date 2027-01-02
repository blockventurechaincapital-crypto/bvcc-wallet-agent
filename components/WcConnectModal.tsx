'use client'
import { useState, useMemo, useRef, useEffect } from 'react'
import {
  createPublicClient, encodeAbiParameters, encodeFunctionData, parseGwei,
  parseUnits, formatUnits, hashTypedData, hashMessage, type Address, type Hex, type PublicClient,
} from 'viem'
import {
  classifyCall, buildKnownSet, getAtomicBatchEnabled, getMaxGas, newBatchId, recordBatch, sendCallsResult,
  getApproveInfo, encodeApproveAmount, MAX_UINT256, PCS_PERMIT2,
  type WcCall, type CallRisk, type RiskLevel, type WcResult,
  type Tr,
} from '@/lib/wcCalls'
import { isUnlimited } from '@/lib/allowanceLimits'
import {
  analyzeTypedData, analyzeMessage, checkOrigin, type TokenMeta,
} from '@/lib/wcSignatures'
import { hashMessage as hashMessage7739, wrapTypedDataSignature } from 'viem/experimental/erc7739'
import { erc7739TypedDataDigest } from '@/lib/erc7739'
import type { PendingRequestTypes } from '@walletconnect/types'
import { BVCC_WALLET_ABI } from '@/lib/abis'
import { ENTRYPOINT_ADDRESS, ENTRYPOINT_ABI, BATCH_MODE } from '@/lib/entrypoint'
import { USEROP_VERIFICATION_GAS, USEROP_PREVERIFICATION_GAS, userOpTotalGas, walletSignerGas } from '@/lib/executeUserOp'
import { signUserOpHash } from '@/lib/walletGeneration'
import { assertCallDataFits, quantumWalletFor, signMessageOnDevice, signTypedOnDevice, typedSigningPlan, type TypedDataInput } from '@/lib/quantum/wallet'
import { quantumErrorText } from '@/lib/quantum/errors'
import { authenticateWebAuthn } from '@/lib/webauthn'
import { useNetwork } from '@/lib/NetworkContext'
import { getNetwork, NETWORKS } from '@/lib/networks'
import { useI18n } from '@/lib/i18n/I18nContext'
import { useSubmitUserOp } from '@/lib/useSubmitUserOp'
import { waitForUserOp, txUrl } from '@/lib/waitForUserOp'
import { suggestGasFees } from '@/lib/gasFees'
import { rpcTransport } from '@/lib/rpc'
import { sanitizeTokenMeta, safeDecimals } from '@/lib/tokenMeta'
import { withSwapFee, swapFeeApplies, type RouterCall } from '@/lib/routerFee'
import { useWalletType } from '@/lib/useWalletType'
import { FEE_NUMERATOR_AGENT, FEE_NUMERATOR_STANDARD, feeRateLabel } from '@/lib/fees'

const ERC1271_ABI = [{
  name: 'isValidSignature',
  type: 'function',
  stateMutability: 'view',
  inputs: [{ name: 'hash', type: 'bytes32' }, { name: 'signature', type: 'bytes' }],
  outputs: [{ name: '', type: 'bytes4' }],
}] as const
const ERC1271_MAGIC = '0x1626ba7e'

// Saldo del token de un approve: sirve para avisar de una aprobación
// desproporcionada sin depender de un umbral fijo (ver lib/allowanceLimits.ts).
const ERC20_BALANCE_ABI = [{
  name: 'balanceOf',
  type: 'function',
  stateMutability: 'view',
  inputs: [{ name: 'account', type: 'address' }],
  outputs: [{ name: '', type: 'uint256' }],
}] as const

// Símbolo y decimales del token de un permiso firmado. Sin esto, "1000000" en un
// PermitSingle de USDC se enseñaría como 0,000000000001 — un importe que parece
// inofensivo y son mil dólares.
const ERC20_META_ABI = [
  { name: 'symbol', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
  { name: 'decimals', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint8' }] },
] as const

// Lo aprobado al contrato que verifica un permiso firmado: es el tope real de
// ese permiso, porque Permit2 no puede mover más de lo que el token le deja.
const ERC20_ALLOWANCE_ABI = [{
  name: 'allowance',
  type: 'function',
  stateMutability: 'view',
  inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }],
  outputs: [{ name: '', type: 'uint256' }],
}] as const

// Permit2 de Uniswap y el de PancakeSwap: el mismo contrato, dos despliegues.
const PERMIT2S = ['0x000000000022d473030f116ddee9f6b43ac78ba3', ...PCS_PERMIT2]

// Símbolo y decimales de unos tokens, leídos en la cadena y saneados. El símbolo
// lo escribe quien despliega el token: si trae invisibles, no es ASCII o no cabe,
// NO se enseña (se queda la dirección abreviada) — un "USDC" con una C cirílica
// no debe poder vestir un importe. Sin decimales representables, el token no
// entra: se sigue formateando como desconocido.
async function leerTokenMeta(client: PublicClient, addrs: string[]): Promise<Record<string, TokenMeta>> {
  const out: Record<string, TokenMeta> = {}
  await Promise.all(addrs.map(async (addr) => {
    try {
      const [rawSym, rawDec] = await Promise.all([
        client.readContract({ address: addr as Address, abi: ERC20_META_ABI, functionName: 'symbol' }),
        client.readContract({ address: addr as Address, abi: ERC20_META_ABI, functionName: 'decimals' }),
      ])
      const decimals = safeDecimals(rawDec)
      if (decimals === null) return
      const m = sanitizeTokenMeta(rawSym, '')
      out[addr] = { symbol: m.suspicious ? `${addr.slice(0, 6)}…` : m.symbol, decimals }
    } catch { /* token ilegible → se queda como desconocido */ }
  }))
  return out
}

function packBytes32(hi: bigint, lo: bigint): Hex {
  return `0x${((hi << 128n) | lo).toString(16).padStart(64, '0')}` as Hex
}

function hexToBytes(hex: Hex): Uint8Array {
  const h = hex.slice(2)
  const arr = new Uint8Array(h.length / 2)
  for (let i = 0; i < arr.length; i++) arr[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16)
  return arr
}

interface WcConnectModalProps {
  request: PendingRequestTypes.Struct
  onApprove: (result: WcResult) => void
  /** Responde a la dApp SIN cerrar el modal. La respuesta no puede depender de
   *  que un humano pulse un boton: si el usuario se va, la operacion ya se hizo
   *  y la dApp se quedaria creyendo que fallo. */
  onRespond?: (result: WcResult) => void
  onClose?: () => void
  onReject: () => void
  walletAddress: string
  credentialId: string | null
}

// Color por nivel de riesgo de una call.
const RISK_COLOR: Record<RiskLevel, string> = {
  safe: '#48bb78',     // verde
  caution: '#D4AF37',  // ámbar
  danger: '#fc8181',   // rojo
}
const RISK_DOT: Record<RiskLevel, string> = { safe: '🟢', caution: '🟡', danger: '🔴' }

// Parámetros de gas de un userOp (editables en el panel Avanzado).
type GasParams = { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint; callGasLimit: bigint }
const VERIF_GAS = USEROP_VERIFICATION_GAS       // verificationGasLimit (firma WebAuthn) — fijo
const PREVERIF_GAS = USEROP_PREVERIFICATION_GAS // preVerificationGas — fijo
const fmtGwei = (wei: bigint) => (Number(wei) / 1e9).toString()

// Address completa, clickable, que abre el explorer en pestaña nueva.
function ExplorerAddress({ addr, explorerBase }: { addr: string; explorerBase?: string }) {
  const style: React.CSSProperties = { color: '#7c93b5', fontFamily: 'monospace', fontSize: '11px', wordBreak: 'break-all' }
  if (!explorerBase || !addr) return <span style={style}>{addr || '—'}</span>
  return (
    <a href={`${explorerBase}/address/${addr}`} target="_blank" rel="noopener noreferrer"
      title="Ver en el explorador" style={{ ...style, textDecoration: 'underline', textDecorationColor: 'rgba(124,147,181,0.4)', cursor: 'pointer' }}>
      {addr} ↗
    </a>
  )
}

// Una fila de call con su badge de riesgo (usada en tx única y en batch).
function CallRow({ index, risk, explorerBase, t, feeNote }: { index?: number; risk: CallRisk; explorerBase?: string; t: Tr; feeNote?: string }) {
  return (
    <div style={{ borderTop: index && index > 0 ? '1px solid rgba(255,255,255,0.04)' : undefined, paddingTop: index ? '8px' : 0, marginTop: index ? '8px' : 0 }}>
      {risk.summary && (
        <div style={{ color: '#e8edf4', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
          {RISK_DOT[risk.level]} {risk.summary}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <span style={{ color: '#4a5568', minWidth: 0 }}>
          {index !== undefined ? `#${index + 1} ` : ''}→ <ExplorerAddress addr={risk.target} explorerBase={explorerBase} />{' '}
          <span style={{ color: risk.targetKnown ? '#48bb78' : '#fc8181', fontSize: '10px' }}>
            ({t(risk.targetKnown ? 'connect.known' : 'connect.unknownTarget')})
          </span>
        </span>
        <span style={{ color: RISK_COLOR[risk.level] }}>{risk.summary ? '' : RISK_DOT[risk.level] + ' '}{risk.fn}</span>
      </div>
      {feeNote && (
        <div style={{ marginTop: '4px', color: '#D4AF37', fontSize: '11px' }}>{feeNote}</div>
      )}
      {risk.warn && (
        <div style={{ marginTop: '4px', color: RISK_COLOR[risk.level], fontSize: '10px' }}>⚠️ {risk.warn}</div>
      )}
    </div>
  )
}

// Campo editable del panel de gas (estilo MetaMask avanzado).
function GasInput({ label, value, onChange, disabled }: {
  label: string; value: string; onChange: (v: string) => void; disabled?: boolean
}) {
  return (
    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', fontSize: '11px', color: '#8892a4' }}>
      <span>{label}</span>
      <input
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        inputMode="decimal"
        style={{
          width: '120px', padding: '5px 8px', backgroundColor: '#06080f',
          border: '1px solid rgba(255,255,255,0.1)', borderRadius: '5px',
          color: '#f0f4f8', fontSize: '12px', fontFamily: 'IBM Plex Mono, monospace', textAlign: 'right',
        }}
      />
    </label>
  )
}

// Turns a raw revert into something a person can read. Takes `t` because it lives
// outside the component — its strings were Spanish-only regardless of the interface.
function friendlyError(raw: string, t: Tr): string {
  const m = raw.toLowerCase()
  if (m.includes('insufficient balance for fee') || m.includes('tokenfeefailed'))
    return t('connect.errInsufficientFee')
  if (m.includes('prefund') || m.includes('aa21') || m.includes("didn't pay"))
    return t('connect.errNoGas')
  if (m.includes('aa23') || m.includes('aa40') || m.includes('out of gas') || m.includes('overflow'))
    return t('connect.errMoreGas')
  if (m.includes('isvalidsignature') || m.includes('1626ba7e'))
    return raw // ya es específico (firma ERC-1271/7739)
  if (m.includes('user rejected') || m.includes('cancel') || m.includes('canceló') || m.includes('notallowed'))
    return t('connect.errCancelled')
  if (m.includes('unrecognized chain') || m.includes('4902'))
    return t('connect.errWrongChain')
  return raw
}

/** execute(BATCH_MODE, calls) de la wallet: el callData de una operación con N llamadas. */
function encodeBatch(exec: { target: Address; value: bigint; callData: Hex }[]): Hex {
  const executionData = encodeAbiParameters(
    [{ type: 'tuple[]', components: [
      { name: 'target', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'callData', type: 'bytes' },
    ]}],
    [exec]
  )
  return encodeFunctionData({ abi: BVCC_WALLET_ABI, functionName: 'execute', args: [BATCH_MODE, executionData] })
}

// Importe nativo exacto, recortado (nunca redondeado hacia arriba: 0,0008075 no
// puede enseñarse como 0,000808 cuando la dApp dice 0,000807) y con el símbolo de
// la red de la petición, no "ETH" siempre.
function formatNative(wei: bigint, symbol: string, dec = 8): string {
  const [i, f = ''] = formatUnits(wei, 18).split('.')
  const ff = f.slice(0, dec).replace(/0+$/, '')
  if (!ff && wei > 0n && i === '0') return `<0.${'0'.repeat(dec - 1)}1 ${symbol}`
  return `${ff ? `${i}.${ff}` : i} ${symbol}`
}

function formatValue(value: string | undefined, symbol: string): string {
  if (!value) return `0 ${symbol}`
  try {
    return formatNative(BigInt(value), symbol)
  } catch {
    return value
  }
}

export default function WcConnectModal({
  request,
  onApprove,
  onRespond,
  onClose,
  onReject,
  walletAddress,
  credentialId,
}: WcConnectModalProps) {
  const { network: currentNetwork } = useNetwork()
  const { t, lang } = useI18n()
  const submitUserOp = useSubmitUserOp()
  // A BVCC Quantum Wallet signs on its USB device instead of a passkey (lib/quantum).
  const quantum = quantumWalletFor(walletAddress)
  // The wallet's own fee rate, in basis points, for swaps that pay the native coin (lib/routerFee.ts).
  // Unknown type: none is added.
  const { walletType } = useWalletType()
  const nativeFeeBips = quantum || walletType === 2 || walletType === 1 ? FEE_NUMERATOR_AGENT / 100n
    : walletType === 0 ? FEE_NUMERATOR_STANDARD / 100n : 0n
  const [loading, setLoading] = useState(false)
  const [loadingMsg, setLoadingMsg] = useState('')
  // Resultado confirmado, pendiente de que el usuario lo vea. Antes se llamaba a
  // onApprove nada mas confirmar y el padre desmontaba el modal en el acto: la
  // operacion salia bien y la ventana desaparecia sin decir nada.
  const [resultado, setResultado] = useState<
    { id: string; hash: Hex; estado: 'esperando' | 'confirmada' | 'pendiente' } | null>(null)
  const respondido = useRef(false)

  // Nada mas confirmar, se le contesta a la dApp. El panel de resultado se queda
  // en pantalla despues, para que el usuario lo lea con calma.
  useEffect(() => {
    if (!resultado || respondido.current) return
    respondido.current = true
    if (onRespond) onRespond(respuesta(resultado.id))
    else onApprove(respuesta(resultado.id))   // sin onRespond, comportamiento de antes
  }, [resultado])   // eslint-disable-line react-hooks/exhaustive-deps
  const [errorMsg, setErrorMsg] = useState('')
  // Firma secuencial (modo una-a-una de wallet_sendCalls)
  const [seqIndex, setSeqIndex] = useState(0)
  const [ack, setAck] = useState(false) // checkbox de "asumo el riesgo" ante calls peligrosas
  const seqHashes = useRef<Hex[]>([])
  const atomicMode = useMemo(() => getAtomicBatchEnabled(), [])
  // Editor de gas (panel Avanzado, estilo MetaMask)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [gasEdited, setGasEdited] = useState(false)
  const [gasMaxFee, setGasMaxFee] = useState('')   // gwei
  const [gasPriority, setGasPriority] = useState('') // gwei
  const [gasLimit, setGasLimit] = useState('')      // unidades
  const [walletBalance, setWalletBalance] = useState<bigint | null>(null)

  // La petición trae su propio chainId ('eip155:42161') — la sesión es multi-red,
  // así que NO asumimos la red activa del wallet: usamos la que pide la dApp.
  const requestedId = useMemo(() => {
    const c = request.params.chainId
    return c?.startsWith('eip155:') ? parseInt(c.slice(7), 10) : NaN
  }, [request.params.chainId])
  // Una red que la app no soporta NO se sustituye por la activa: se firmaría o
  // se enviaría en otra red de la que la dApp cree, y la firma no le valdría.
  const unsupportedChain = useMemo(() => {
    if (!Number.isFinite(requestedId)) return false
    try { getNetwork(requestedId); return false } catch { return true }
  }, [requestedId])
  const network = useMemo(() => {
    if (Number.isFinite(requestedId)) {
      try { return getNetwork(requestedId) } catch { /* se bloquea abajo con unsupportedChain */ }
    }
    return currentNetwork
  }, [requestedId, currentNetwork])

  const publicClient = useMemo(
    () => createPublicClient({ chain: network.viemChain, transport: rpcTransport(network) }),
    [network.chainId] // eslint-disable-line react-hooks/exhaustive-deps
  )

  // ¿Existe la wallet en la red que pide la dApp? Una firma la valida el propio
  // contrato (ERC-1271) y una operación la ejecuta él: sin contrato en esa red,
  // las dos fallan — y antes se descubría al final, con un error interno de viem.
  // null = no se sabe (RPC caído): no se bloquea por una lectura fallida.
  const [deployedHere, setDeployedHere] = useState<boolean | null>(null)
  const [deployedOn, setDeployedOn] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let code: string | undefined
      try { code = await publicClient.getCode({ address: walletAddress as Address }) } catch { return }
      const existe = !!code && code !== '0x'
      if (cancelled) return
      setDeployedHere(existe)
      if (existe) return
      // Dónde sí existe, para decirlo con nombres.
      const otras = await Promise.all(NETWORKS.filter((n) => n.chainId !== network.chainId).map(async (n) => {
        try {
          const c = await createPublicClient({ chain: n.viemChain, transport: rpcTransport(n) })
            .getCode({ address: walletAddress as Address })
          return c && c !== '0x' ? n.name : null
        } catch { return null }
      }))
      if (!cancelled) setDeployedOn(otras.filter((x): x is string => !!x))
    })()
    return () => { cancelled = true }
  }, [publicClient, walletAddress, network.chainId])
  const blocked = unsupportedChain || deployedHere === false

  const { method, params } = request.params.request
  // Quién pide la firma. El relay de WalletConnect ya compara el origen real con
  // el dominio que la dApp declara: antes se cogía solo el nombre y se tiraba el
  // veredicto, y sin nombre se pintaba el chainId ('eip155:1') en su hueco — un
  // dato falso donde debería estar quién te pide firmar.
  const originCheck = useMemo(
    () => checkOrigin((request as { verifyContext?: unknown }).verifyContext, t),
    [request], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const isTypedData = method === 'eth_signTypedData_v4' || method === 'eth_signTypedData'
  const txData = method === 'eth_sendTransaction' ? params[0] : null
  const signMessage = method === 'personal_sign' ? params[0] : null
  const typedData = isTypedData ? params[1] : null
  // A quantum wallet's device decodes some permits (Permit2 PermitSingle and PermitBatch, EIP-2612
  // Permit) and signs any other EIP-712 data only blind, with BLIND TYPED DATA on. What it refuses
  // either way is refused here, before any approval: the user just rejects, and the dApp gets its answer.
  const quantumTypedPlan = useMemo((): { refusal: string | null; blind: boolean } | null => {
    if (!quantum || !isTypedData || !typedData) return null
    try {
      const td = (typeof typedData === 'string' ? JSON.parse(typedData) : typedData) as TypedDataInput
      const domain = { ...(td.domain ?? {}) }
      if (domain.chainId !== undefined) domain.chainId = Number(domain.chainId)
      return { refusal: null, blind: typedSigningPlan({ ...td, domain }, network.chainId, quantum).blind }
    } catch (err) {
      return { refusal: quantumErrorText(t, err), blind: false }
    }
  }, [quantum, isTypedData, typedData, network.chainId, t])
  const quantumTypedRefusal = quantumTypedPlan?.refusal ?? null
  const quantumBlindTyped = quantumTypedPlan?.blind === true
  const sendCalls = method === 'wallet_sendCalls' ? (params[0] as { calls?: WcCall[]; version?: string }) : null
  // Lo que recibe la dApp: el hash, o el id del lote en el formato de su versión de EIP-5792.
  function respuesta(id: string): WcResult {
    return sendCalls ? sendCallsResult(sendCalls.version, id) : id
  }

  // ── Clasificación de riesgo de las llamadas ────────────────────────────────
  const known = useMemo(() => buildKnownSet(walletAddress), [walletAddress])
  const allCalls: WcCall[] = useMemo(() => {
    if (method === 'wallet_sendCalls') return sendCalls?.calls ?? []
    if (method === 'eth_sendTransaction' && txData) return [txData as WcCall]
    return []
  }, [method, sendCalls, txData])

  // Edición del límite de approve (estilo MetaMask): override del monto por índice
  // de call. `effectiveCalls` re-codifica la calldata con el nuevo monto antes de
  // clasificar/estimar/firmar. `approveInput` guarda el texto del editor por índice.
  const [approveOverrides, setApproveOverrides] = useState<Record<number, bigint>>({})
  const [approveInput, setApproveInput] = useState<Record<number, string>>({})
  const effectiveCalls: WcCall[] = useMemo(() => allCalls.map((c, i) => {
    const ov = approveOverrides[i]
    if (ov === undefined) return c
    try { return { ...c, data: encodeApproveAmount(c, ov) } } catch { return c }
  }), [allCalls, approveOverrides])

  // Saldo del usuario en el token de cada approve, por índice de call. Es la
  // referencia con la que se decide si una aprobación es desproporcionada; sin
  // ella el aviso solo puede mirar el umbral fijo.
  const [approveBalances, setApproveBalances] = useState<Record<number, bigint>>({})
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const out: Record<number, bigint> = {}
      await Promise.all(allCalls.map(async (c, i) => {
        const info = getApproveInfo(c)
        if (!info?.token) return
        try {
          out[i] = await publicClient.readContract({
            address: info.token as Address, abi: ERC20_BALANCE_ABI,
            functionName: 'balanceOf', args: [walletAddress as Address],
          }) as bigint
        } catch { /* token ilegible → se clasifica sin saldo de referencia */ }
      }))
      if (!cancelled) setApproveBalances(out)
    })()
    return () => { cancelled = true }
  }, [allCalls, publicClient, walletAddress])

  // Tokens de la operación que el decodificador no conoce: se leen en la cadena y
  // se vuelve a clasificar con su símbolo y decimales. Sin esto, un importe de un
  // token de 6 decimales se escribía como si tuviera 18.
  const [callTokenMeta, setCallTokenMeta] = useState<Record<string, TokenMeta>>({})
  const risks = useMemo(
    () => effectiveCalls.map((c, i) => classifyCall(c, known, t, { self: walletAddress, saldoToken: approveBalances[i], nativeSymbol: network.nativeToken.symbol, tokenMeta: callTokenMeta, chainId: network.chainId })),
    [effectiveCalls, known, walletAddress, approveBalances, network.nativeToken.symbol, callTokenMeta, network.chainId], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const callTokens = useMemo(() => {
    const set = new Set<string>()
    for (const r of risks) for (const a of r.unknownTokens ?? []) set.add(a)
    for (const c of allCalls) {
      const info = getApproveInfo(c, callTokenMeta)
      if (info && !info.decimalsKnown) set.add(info.token)
    }
    return [...set].filter((a) => !(a in callTokenMeta)).sort().join(',')
  }, [risks, allCalls, callTokenMeta])
  const [tokensLeidos, setTokensLeidos] = useState('')
  useEffect(() => {
    // Se lee cada lista una sola vez: si un token no se deja leer, no se reintenta en bucle.
    if (!callTokens || callTokens === tokensLeidos) return
    let cancelled = false
    ;(async () => {
      const out = await leerTokenMeta(publicClient as PublicClient, callTokens.split(','))
      if (cancelled) return
      setTokensLeidos(callTokens)
      if (Object.keys(out).length) setCallTokenMeta((prev) => ({ ...prev, ...out }))
    })()
    return () => { cancelled = true }
  }, [callTokens, tokensLeidos, publicClient])

  // The BVCC fee line of each call, where the fee applies (lib/routerFee.ts).
  const feeNotes = useMemo(() => effectiveCalls.map((c) => {
    try {
      const original = toCall(c)
      const sent = withSwapFee(original, walletAddress as Address, network.chainId, nativeFeeBips)
      if (!swapFeeApplies(original, sent, walletAddress as Address, network.chainId)) return undefined
      const rate = feeRateLabel(nativeFeeBips * 100n)
      return nativeFeeBips ? t('connect.swapFee', { rate: lang === 'es' ? rate.replace('.', ',') : rate }) : t('connect.swapFeeNoRate')
    } catch {
      return undefined
    }
  }), [effectiveCalls, walletAddress, network.chainId, nativeFeeBips, t, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  const seqMode = method === 'wallet_sendCalls' && !atomicMode

  // A quantum wallet's device signs up to 8 KB of callData: say so before the user approves.
  const quantumTxRefusal = useMemo(() => {
    const now = seqMode ? effectiveCalls.slice(seqIndex, seqIndex + 1) : effectiveCalls
    if (!quantum || !now.length) return null
    try {
      assertCallDataFits(encodeBatch(toExec(now)))
      return null
    } catch (err) {
      // Calls that do not even encode fail later, with their own error.
      return (err as { code?: unknown })?.code === 'CALLDATA_TOO_LARGE' ? quantumErrorText(t, err) : null
    }
  }, [quantum, seqMode, seqIndex, effectiveCalls, t]) // eslint-disable-line react-hooks/exhaustive-deps
  const quantumRefusal = quantumTypedRefusal ?? quantumTxRefusal
  // A Permit2 permit usually ends up inside the dApp's next transaction: the network then checks
  // two ML-DSA-65 signatures, which nearly doubles the gas.
  const quantumPermitHint = !!quantum && !atomicMode && isTypedData && !quantumTypedRefusal && (() => {
    try {
      const primary = (typeof typedData === 'string' ? JSON.parse(typedData) : typedData)?.primaryType
      return primary === 'PermitSingle' || primary === 'PermitBatch'
    } catch { return false }
  })()

  // ── Lo que se firma sin enviar nada ────────────────────────────────────────
  // Estas dos vías no pasaban por ninguna clasificación: el typed data se pintaba
  // recortado a 120 caracteres (que son el bloque `types`, o sea el esquema: el
  // spender y el importe quedaban fuera) y el mensaje se decodificaba a texto sin
  // mirar qué traía. No mueven gas, y por eso son la forma más barata de vaciar
  // una wallet: un PermitSingle es una firma y el gasto viene después.
  const [sigTokenMeta, setSigTokenMeta] = useState<Record<string, TokenMeta>>({})
  const [sigCaps, setSigCaps] = useState<Record<string, bigint>>({})
  const typedRisk = useMemo(
    () => (typedData ? analyzeTypedData(typedData, known, t, { self: walletAddress, meta: sigTokenMeta, caps: sigCaps }) : null),
    [typedData, known, walletAddress, sigTokenMeta, sigCaps], // eslint-disable-line react-hooks/exhaustive-deps
  )
  // Un login SIWE solo queda atado al dominio que escribe la dApp en el mensaje;
  // se compara con el origen que verificó el relay, que es lo que la cabecera
  // enseña con su ✓ justo encima.
  const msgRisk = useMemo(
    () => (signMessage ? analyzeMessage(String(signMessage), t, {
      origin: originCheck.known ? originCheck.origin : undefined,
      originVerified: originCheck.level === 'safe',
      self: walletAddress,
      chainId: network.chainId,
    }) : null),
    [signMessage, originCheck, walletAddress, network.chainId], // eslint-disable-line react-hooks/exhaustive-deps
  )

  // Símbolo y decimales de los tokens del permiso. Se piden por la lista que
  // devuelve el análisis, no por el objeto entero: así el efecto no se repite
  // cuando el resultado se recalcula con los metadatos ya puestos.
  const sigTokens = typedRisk?.tokens.join(',') ?? ''
  useEffect(() => {
    if (!sigTokens) return
    let cancelled = false
    ;(async () => {
      const out = await leerTokenMeta(publicClient as PublicClient, sigTokens.split(','))
      if (!cancelled && Object.keys(out).length) setSigTokenMeta(out)
    })()
    return () => { cancelled = true }
  }, [sigTokens, publicClient])

  // Un permiso de Permit2 queda vivo hasta su caducidad; lo que de verdad lo
  // limita es lo aprobado al contrato verificador. Se lee para poder decirlo.
  const sigKind = typedRisk?.kind
  const sigVerifier = typedRisk?.verifyingContract
  useEffect(() => {
    if (!sigTokens || !sigVerifier || (sigKind !== 'permitSingle' && sigKind !== 'permitBatch')) return
    let cancelled = false
    ;(async () => {
      const out: Record<string, bigint> = {}
      await Promise.all(sigTokens.split(',').map(async (addr) => {
        try {
          out[addr] = await publicClient.readContract({
            address: addr as Address, abi: ERC20_ALLOWANCE_ABI, functionName: 'allowance',
            args: [walletAddress as Address, sigVerifier as Address],
          }) as bigint
        } catch { /* ilegible → la nota dice el tope sin cifra */ }
      }))
      if (!cancelled && Object.keys(out).length) setSigCaps(out)
    })()
    return () => { cancelled = true }
  }, [sigTokens, sigKind, sigVerifier, publicClient, walletAddress])

  // ¿Hay que marcar el checkbox de riesgo? En secuencial, según la call actual;
  // en atómico / tx única, si cualquiera es peligrosa. Y ahora también por lo que
  // se firma y por quién lo pide: cada motivo se enseña, en vez de un texto fijo
  // que hablaba de aprobaciones aunque el peligro fuera otro.
  const ackReasons = useMemo(() => {
    const out: string[] = []
    const callsDanger = seqMode
      ? risks[seqIndex]?.level === 'danger'
      : risks.some((r) => r.level === 'danger')
    if (callsDanger) out.push(t(seqMode ? 'connect.ackCalls' : 'connect.ackCallsBatch'))
    if (typedRisk?.level === 'danger') out.push(t('connect.ackSignature'))
    if (msgRisk?.level === 'danger') out.push(t(msgRisk.siwe?.match === 'mismatch' ? 'connect.ackSiwe' : 'connect.ackMessage'))
    if (originCheck.level === 'danger') out.push(originCheck.warn ?? t('connect.ackOrigin'))
    return out
  }, [risks, seqIndex, seqMode, typedRisk, msgRisk, originCheck]) // eslint-disable-line react-hooks/exhaustive-deps
  const needsAck = ackReasons.length > 0

  const isTxMethod = method === 'eth_sendTransaction' || method === 'wallet_sendCalls'
  // Calls que cuentan para el gas sugerido (en secuencial, solo la call actual).
  const gasCalls = useMemo(
    () => (seqMode ? (effectiveCalls[seqIndex] ? [effectiveCalls[seqIndex]] : []) : effectiveCalls),
    [seqMode, effectiveCalls, seqIndex],
  )

  // Prerrellenar el editor de gas con la estimación + leer saldo del wallet.
  // No sobrescribe si el usuario ya editó a mano (gasEdited).
  useEffect(() => {
    if (!isTxMethod || gasCalls.length === 0) return
    let cancelled = false
    ;(async () => {
      try {
        const bal = await publicClient.getBalance({ address: walletAddress as Address })
        if (!cancelled) setWalletBalance(bal)
      } catch { /* ignora */ }
      if (gasEdited) return
      try {
        const g = await suggestGasParams(toExec(gasCalls))
        if (!cancelled && !gasEdited) {
          setGasMaxFee(fmtGwei(g.maxFeePerGas))
          setGasPriority(fmtGwei(g.maxPriorityFeePerGas))
          setGasLimit(g.callGasLimit.toString())
        }
      } catch { /* ignora */ }
    })()
    return () => { cancelled = true }
  }, [gasCalls, isTxMethod]) // eslint-disable-line react-hooks/exhaustive-deps

  // Firma WebAuthn (Face ID) sobre un digest, codificada en el formato que
  // espera SignerWebAuthn (mismo tuple que la firma de UserOps).
  async function signDigestWithWebAuthn(digest: Hex): Promise<Hex> {
    const { r, s, authenticatorData, clientDataJSON: clientDataHex } =
      await authenticateWebAuthn(credentialId, hexToBytes(digest))
    const clientDataStr = new TextDecoder().decode(hexToBytes(clientDataHex))
    return encodeAbiParameters(
      [
        { name: 'r', type: 'bytes32' },
        { name: 's', type: 'bytes32' },
        { name: 'challengeIndex', type: 'uint256' },
        { name: 'typeIndex', type: 'uint256' },
        { name: 'authenticatorData', type: 'bytes' },
        { name: 'clientDataJSON', type: 'string' },
      ],
      [
        `0x${r.toString(16).padStart(64, '0')}` as Hex,
        `0x${s.toString(16).padStart(64, '0')}` as Hex,
        BigInt(clientDataStr.indexOf('"challenge":')),
        BigInt(clientDataStr.indexOf('"type":')),
        authenticatorData,
        clientDataStr,
      ]
    )
  }

  // Domain EIP-712 del wallet (verifier) — leído on-chain, requerido por ERC-7739
  async function getVerifierDomain() {
    const { domain } = await publicClient.getEip712Domain({ address: walletAddress as Address })
    return {
      name: domain.name,
      version: domain.version,
      chainId: Number(domain.chainId),
      verifyingContract: domain.verifyingContract,
      salt: domain.salt,
    }
  }

  // Guard de runtime: antes de responder a la dApp, validar la firma contra el
  // propio wallet (ERC-1271). Si no valida on-chain, no la entregamos.
  async function assertValidOnChain(appHash: Hex, signature: Hex) {
    const magic = await publicClient.readContract({
      address: walletAddress as Address,
      abi: ERC1271_ABI,
      functionName: 'isValidSignature',
      args: [appHash, signature],
    })
    if (magic !== ERC1271_MAGIC) {
      throw new Error('La firma no valida on-chain (isValidSignature != 0x1626ba7e)')
    }
  }

  // calls → tuple[] de ejecución ERC-7821. A Uniswap Universal Router swap gets the BVCC fee
  // applied to what it pays, an ERC-20 or the native coin (lib/routerFee.ts).
  function toCall(c: WcCall): RouterCall {
    return {
      target: ((c.to ?? c.target) ?? walletAddress) as Address,
      value: c.value ? BigInt(c.value) : 0n,
      callData: (c.data && c.data !== '0x') ? c.data as Hex : '0x' as Hex,
    }
  }
  function toExec(calls: WcCall[]) {
    return calls.map((c) => withSwapFee(toCall(c), walletAddress as Address, network.chainId, nativeFeeBips))
  }

  // Estima precio de gas + callGasLimit. callGasLimit = suma de estimaciones por
  // call (x2 margen por el fee snapshot); si alguna falla (approve+acción en
  // batch) → fallback generoso por nº de calls. Floor 500k, cap 8M.
  async function suggestGasParams(exec: ReturnType<typeof toExec>): Promise<GasParams> {
    const { maxFeePerGas, maxPriorityFeePerGas } = await suggestGasFees(publicClient, network.chainId)
    let callGasLimit = 0n
    let estimated = true
    for (const c of exec) {
      try {
        callGasLimit += await publicClient.estimateGas({
          account: walletAddress as Address, to: c.target, value: c.value, data: c.callData,
        })
      } catch { estimated = false; break }
    }
    const measured = estimated ? callGasLimit : 0n
    callGasLimit = estimated ? callGasLimit * 2n + 150_000n : 1_500_000n * BigInt(exec.length)
    const cap = getMaxGas(network.chainId)               // por red (L1 3M / L2 8M) o override del usuario
    if (callGasLimit < 500_000n) callGasLimit = 500_000n
    if (callGasLimit > cap) callGasLimit = cap >= 500_000n ? cap : 500_000n
    // Un permiso de una cartera cuántica dentro de la llamada son ~3,7 M más (la red comprueba otra
    // firma ML-DSA-65): por debajo de lo medido fallaría seguro, y el gas se pagaría igual.
    if (quantum && callGasLimit < measured * 115n / 100n) callGasLimit = measured * 115n / 100n
    return { maxFeePerGas, maxPriorityFeePerGas, callGasLimit }
  }

  // Construye UN userOp con N llamadas (ERC-7821 batch), lo firma con Face ID y lo
  // envía. Sirve tanto para eth_sendTransaction (1 call) como para wallet_sendCalls.
  // `override` = valores de gas editados a mano por el usuario (panel Avanzado).
  async function buildAndSubmitBatch(calls: WcCall[], override?: GasParams): Promise<string> {
    if (!calls.length) throw new Error(t('connect.errNoCalls'))

    const exec = toExec(calls)
    const callData = encodeBatch(exec)

    setLoadingMsg(t('connect.fetchingNonce'))
    const nonce = await publicClient.readContract({
      address: walletAddress as Address,
      abi: BVCC_WALLET_ABI,
      functionName: 'getNonce',
      args: [],
    })

    // Gas: el override manual del usuario tiene prioridad sobre la estimación.
    const { maxFeePerGas, maxPriorityFeePerGas, callGasLimit } = override ?? await suggestGasParams(exec)

    const userOp = {
      sender: walletAddress as Address,
      nonce,
      initCode: '0x' as Hex,
      callData,
      // A quantum wallet's ML-DSA-65 check needs ~3.9M verification gas (lib/quantum/wallet.ts).
      accountGasLimits: packBytes32(quantum ? walletSignerGas(walletAddress, callData).verification : VERIF_GAS, callGasLimit),
      preVerificationGas: quantum ? walletSignerGas(walletAddress, callData).preVerification : PREVERIF_GAS,
      gasFees: packBytes32(maxPriorityFeePerGas, maxFeePerGas),
      paymasterAndData: '0x' as Hex,
      signature: '0x' as Hex,
    }

    // ── 6. userOpHash → Face ID → firma WebAuthn ────────────────────────────
    setLoadingMsg(t('connect.computingHash'))
    const userOpHash = await publicClient.readContract({
      address: ENTRYPOINT_ADDRESS,
      abi: ENTRYPOINT_ABI,
      functionName: 'getUserOpHash',
      args: [userOp],
    }) as Hex

    setLoadingMsg(quantum ? t('quantum.waitingDevice') : t('connect.waitingFaceId'))
    // A quantum wallet signs on the USB device, which shows every call (or, with blind
    // signing on, the undecoded ones) before the user approves.
    const signature = quantum
      ? await signUserOpHash({ client: publicClient, network, walletAddress: walletAddress as Address, credentialId: null, userOp, userOpHash })
      : await signDigestWithWebAuthn(userOpHash)

    // ── 7. Enviar (bundler o fallback wallet conectada) ─────────────────────
    setLoadingMsg(t('connect.sendingTx'))
    const { txHash } = await submitUserOp({
      chainId: network.chainId,
      userOp: {
        ...userOp,
        nonce: (nonce as bigint).toString(),
        preVerificationGas: userOp.preVerificationGas.toString(),
        signature,
      },
    })
    return txHash
  }

  // Override de gas si el usuario editó el panel Avanzado (lanza si es inválido).
  function gasOverrideFromFields(): GasParams | undefined {
    if (!gasEdited) return undefined
    let override: GasParams
    try {
      override = {
        maxFeePerGas: parseGwei(gasMaxFee),
        maxPriorityFeePerGas: parseGwei(gasPriority || '0'),
        callGasLimit: BigInt(gasLimit),
      }
    } catch { throw new Error('Valores de gas inválidos.') }
    if (override.callGasLimit < 21_000n) throw new Error('El gas limit es demasiado bajo.')
    if (override.maxFeePerGas <= 0n) throw new Error('El max fee debe ser mayor que 0.')
    return override
  }

  async function handleApprove() {
    setLoading(true)
    setErrorMsg('')
    try {
      const gasOverride = gasOverrideFromFields()

      if (method === 'eth_sendTransaction') {
        // La rama mas usada: casi cualquier dApp manda el swap por aqui. Antes
        // devolvia el hash y cerraba en el acto, sin comprobar nada.
        const txHash = await buildAndSubmitBatch([effectiveCalls[0]], gasOverride)
        // Se le contesta a la dApp con el hash EN CUANTO se emite, que es lo
        // estandar en eth_sendTransaction: la dApp espera la confirmacion por su
        // cuenta. Hacerla esperar aqui no aporta nada y en L1 son minutos.
        setResultado({ id: txHash, hash: txHash as Hex, estado: 'esperando' })
        const res = await waitForUserOp(txHash as Hex, network, { wallet: walletAddress as Address })
        if (res.estado === 'fallida') {
          throw new Error(res.donde === 'ejecucion'
            ? 'La operación se ejecutó pero no se completó. El gas sí se cobró.'
            : 'La red rechazó la operación antes de ejecutarla. No se ha movido nada.')
        }
        if (res.estado === 'reemplazada') {
          throw new Error('Otra transacción ocupó su lugar antes de confirmar. No se ha movido nada: vuelve a intentarlo.')
        }
        setResultado({ id: txHash, hash: txHash as Hex, estado: res.estado === 'confirmada' ? 'confirmada' : 'pendiente' })

      } else if (method === 'wallet_sendCalls') {
        const calls = effectiveCalls
        if (!calls.length) throw new Error('wallet_sendCalls sin llamadas')

        if (atomicMode) {
          // ── Modo ATÓMICO (opt-in): todas las calls en un userOp, una Face ID ──
          const txHash = await buildAndSubmitBatch(calls, gasOverride)
          // Un lote atómico es una sola transacción: su hash sirve de id, y la dApp puede
          // seguir preguntando por él aunque esta página se recargue.
          const id = txHash
          recordBatch(id, network.chainId, [txHash as Hex])
          setResultado({ id, hash: txHash as Hex, estado: 'esperando' })
          // Antes se daba por aprobado con solo tener el hash. Un préstamo o un
          // LP puede minarse y fallar por dentro: se lo estábamos diciendo a la
          // dApp como bueno.
          const res = await waitForUserOp(txHash as Hex, network, { wallet: walletAddress as Address })
          if (res.estado === 'fallida') {
            throw new Error(res.donde === 'ejecucion'
              ? 'La operación se ejecutó pero no se completó. El gas sí se cobró.'
              : 'La red rechazó la operación antes de ejecutarla. No se ha movido nada.')
          }
          if (res.estado === 'reemplazada') {
            throw new Error('Otra transacción ocupó su lugar antes de confirmar. No se ha movido nada: vuelve a intentarlo.')
          }
          setResultado({ id, hash: txHash as Hex, estado: res.estado === 'confirmada' ? 'confirmada' : 'pendiente' })
        } else {
          // ── Modo SECUENCIAL (por defecto): firma la call actual, espera a que
          //    mine, avanza. Paramos en fallo. Cada call es su propia Face ID. ──
          const txHash = await buildAndSubmitBatch([calls[seqIndex]], gasOverride) as Hex
          setLoadingMsg(t('connect.sendingTx'))
          // Mirar solo el recibo no basta: la transacción puede minarse con
          // éxito y la UserOperation haber fallado dentro (ver lib/waitForUserOp).
          const res = await waitForUserOp(txHash as Hex, network, { wallet: walletAddress as Address })
          seqHashes.current = [...seqHashes.current, txHash]

          if (res.estado === 'fallida') {
            throw new Error(res.donde === 'ejecucion'
              ? 'La llamada se ejecutó pero revirtió on-chain. El lote se detuvo aquí.'
              : 'La red rechazó la llamada antes de ejecutarla. El lote se detuvo aquí.')
          }
          if (res.estado === 'reemplazada') {
            throw new Error('Otra transacción ocupó su lugar antes de confirmar. El lote se detuvo aquí: vuelve a intentarlo.')
          }
          if (seqIndex + 1 >= calls.length) {
            const id = newBatchId()
            recordBatch(id, network.chainId, seqHashes.current)
            setResultado({ id, hash: txHash as Hex, estado: res.estado === 'confirmada' ? 'confirmada' : 'pendiente' })
          } else {
            // Quedan calls: avanzar y dejar el modal abierto para la siguiente firma.
            // Reset de ack y gas para que la siguiente call se evalúe/estime de cero.
            setSeqIndex(seqIndex + 1)
            setAck(false)
            setGasEdited(false)
          }
        }

      } else if (method === 'personal_sign') {
        // ERC-7739 PersonalSign anidado: digest = typed data del domain del wallet
        // sobre PersonalSign(bytes prefixed). Firmado con Face ID. El verificador
        // (dApp/contrato) valida vía ERC-1271 isValidSignature.
        const msgHex = signMessage as Hex
        let sig: Hex
        if (quantum) {
          // The device shows the full text and builds the same ERC-7739 digest itself.
          setLoadingMsg(t('quantum.waitingDevice'))
          sig = await signMessageOnDevice({ network, record: quantum, message: hexToBytes(msgHex) })
        } else {
          setLoadingMsg(t('connect.computingHash'))
          const verifierDomain = await getVerifierDomain()
          const digest = hashMessage7739({ message: { raw: msgHex }, verifierDomain })

          setLoadingMsg(t('connect.waitingFaceId'))
          sig = await signDigestWithWebAuthn(digest)
        }

        await assertValidOnChain(hashMessage({ raw: msgHex }), sig)
        onApprove(sig)

      } else if (isTypedData) {
        // ERC-7739 TypedDataSign anidado (p.ej. Permit2 de Uniswap): se firma el
        // digest anidado con Face ID y se envuelve la firma con el domain de la
        // dApp + contentsHash + descriptor, formato que decodifica el ERC7739 de OZ.
        const td = typeof typedData === 'string' ? JSON.parse(typedData) : typedData
        const { types, primaryType, message } = td
        // Normalizar el domain: viem (wrapTypedDataSignature / hashTypedData /
        // hashAppDomain) solo incluye chainId en el EIP712Domain si es number|bigint.
        // Algunos payloads WC lo mandan como string ("42161" / "0xa4b1") → quedaría
        // EXCLUIDO del appSeparator y la firma no validaría (ni para el wallet ni para
        // Permit2). Lo coercemos a number para que se incluya de forma consistente.
        const domain = { ...(td.domain ?? {}) }
        if (domain.chainId !== undefined && typeof domain.chainId !== 'bigint') {
          domain.chainId = Number(domain.chainId)
        }

        let wrapped: Hex
        if (quantum) {
          // Only the two permits the device decodes (Permit2, EIP-2612); it rebuilds their hash.
          setLoadingMsg(t('quantum.waitingDevice'))
          wrapped = await signTypedOnDevice({ network, record: quantum, typedData: { domain, types, primaryType, message } as TypedDataInput })
        } else {
          setLoadingMsg(t('connect.computingHash'))
          const verifierDomain = await getVerifierDomain()
          const digest = erc7739TypedDataDigest({ domain, types, primaryType, message, verifierDomain })

          setLoadingMsg(t('connect.waitingFaceId'))
          const webauthnSig = await signDigestWithWebAuthn(digest)
          wrapped = wrapTypedDataSignature({ domain, types, primaryType, message, signature: webauthnSig })
        }

        await assertValidOnChain(hashTypedData({ domain, types, primaryType, message }), wrapped)
        onApprove(wrapped)

      } else {
        throw new Error(`Método no soportado: ${method}`)
      }
    } catch (err: unknown) {
      // Si ya se habia pintado el panel de espera y luego resulta que la
      // operacion fallo, hay que retirarlo: si no, el error queda tapado detras.
      setResultado(null)
      setErrorMsg(quantum && typeof (err as { code?: unknown })?.code === 'string'
        ? quantumErrorText(t, err)
        : friendlyError(err instanceof Error ? err.message : String(err), t))
    } finally {
      setLoading(false)
      setLoadingMsg('')
    }
  }

  // Editor del límite de un approve (estilo MetaMask). Solo se muestra si la call
  // de índice `i` es un approve. Re-codifica la calldata vía approveOverrides.
  function approveEditor(i: number) {
    const info = getApproveInfo(allCalls[i], callTokenMeta)
    if (!info) return null
    // Sin decimales no hay forma segura de convertir lo que se escriba: "100"
    // con 18 supuestos en un token de 6 aprobaría un billón de veces más.
    if (!info.decimalsKnown) {
      return (
        <div style={{ marginTop: '8px', padding: '10px', borderRadius: '8px', background: 'rgba(212,175,55,0.06)', border: '1px solid rgba(212,175,55,0.18)', fontSize: '10px', color: '#8892a4', lineHeight: 1.5 }}>
          {t('connect.approveNoDecimals')}
        </div>
      )
    }
    const ov = approveOverrides[i]
    const effective = ov ?? info.amount
    const effectiveLabel = isUnlimited(effective)
      ? t('connect.unlimited')
      : `${formatUnits(effective, info.decimals)} ${info.symbol}`
    const applyCustom = () => {
      const raw = (approveInput[i] ?? '').trim().replace(',', '.')
      if (!raw) return
      try {
        setApproveOverrides({ ...approveOverrides, [i]: parseUnits(raw, info.decimals) })
        setErrorMsg('')
      } catch { setErrorMsg('Monto inválido') }
    }
    return (
      <div style={{ marginTop: '8px', padding: '10px', borderRadius: '8px', background: 'rgba(212,175,55,0.06)', border: '1px solid rgba(212,175,55,0.18)' }}>
        <div style={{ fontSize: '11px', color: '#D4AF37', marginBottom: '6px' }}>
          Límite de gasto · {info.symbol} {ov !== undefined && <span style={{ color: '#8892a4' }}>(modificado)</span>}
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <input
            value={approveInput[i] ?? ''}
            onChange={(e) => setApproveInput({ ...approveInput, [i]: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') applyCustom() }}
            placeholder={info.unlimited ? t('connect.unlimited') : formatUnits(info.amount, info.decimals)}
            inputMode="decimal"
            style={{ flex: 1, minWidth: '90px', padding: '6px 8px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.1)', background: '#0d1017', color: '#f0f4f8', fontSize: '12px' }}
          />
          <button type="button" onClick={applyCustom}
            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid rgba(212,175,55,0.4)', background: 'transparent', color: '#D4AF37', fontSize: '11px', cursor: 'pointer' }}>
            Aplicar
          </button>
          <button type="button" onClick={() => { setApproveOverrides({ ...approveOverrides, [i]: MAX_UINT256 }); setApproveInput({ ...approveInput, [i]: '' }) }}
            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', color: '#8892a4', fontSize: '11px', cursor: 'pointer' }}>
            ∞
          </button>
        </div>
        <div style={{ marginTop: '6px', fontSize: '10px', color: '#8892a4' }}>
          Aprobarás: <span style={{ color: '#f0f4f8' }}>{effectiveLabel}</span>
        </div>
        {info.kind === 'erc20' && PERMIT2S.includes(info.spender) && (
          <div style={{ marginTop: '6px', fontSize: '10px', color: '#8892a4', lineHeight: 1.5 }}>
            ℹ️ {t('connect.permit2CapHint')}
          </div>
        )}
      </div>
    )
  }

  // ── Resultado confirmado ────────────────────────────────────────────────────
  // La operacion ya salio bien; se enseña unos segundos con el hash pinchable y
  // luego se responde a la dApp. Antes esto no existia: se respondia y el modal
  // desaparecia en el mismo instante, sin que el usuario viera nada.
  if (resultado) {
    return (
      <div style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        backgroundColor: 'rgba(0,0,0,0.75)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
      }}>
        <div style={{ backgroundColor: '#0d1117', border: '1px solid #1c2333', borderRadius: '12px', padding: '32px 24px', maxWidth: '380px', width: '100%', textAlign: 'center' }}>
          <div style={{ width: '56px', height: '56px', margin: '0 auto 18px', borderRadius: '50%', backgroundColor: resultado.estado === 'confirmada' ? 'rgba(212,175,55,0.15)' : 'rgba(136,146,164,0.15)', border: `2px solid ${resultado.estado === 'confirmada' ? '#D4AF37' : '#8892a4'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '26px' }}>
            {resultado.estado === 'confirmada' ? '✓' : '⏳'}
          </div>
          <h3 style={{ margin: '0 0 8px', fontSize: '17px', fontWeight: 700, color: '#f0f4f8' }}>
            {resultado.estado === 'confirmada' ? t('connect.doneTitle')
              : resultado.estado === 'esperando' ? t('connect.waitingTitle')
              : t('connect.stillPendingTitle')}
          </h3>
          <p style={{ margin: '0 0 16px', fontSize: '12px', color: '#8892a4', lineHeight: 1.5 }}>
            {resultado.estado === 'confirmada' ? t('connect.doneNote')
              : resultado.estado === 'esperando' ? t('connect.waitingNote')
              : t('connect.stillPendingNote')}
          </p>
          <a href={txUrl(network, resultado.hash)} target="_blank" rel="noopener noreferrer"
             style={{ display: 'block', marginBottom: '20px', fontSize: '11px', fontFamily: 'monospace', color: '#63b3ed', textDecoration: 'none' }}>
            {resultado.hash.slice(0, 10)}...{resultado.hash.slice(-8)} ↗
          </a>
          <button
            onClick={() => (onClose ? onClose() : onApprove(respuesta(resultado.id)))}
            style={{ width: '100%', padding: '12px', backgroundColor: '#D4AF37', border: 'none', borderRadius: '8px', color: '#000', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
          >
            {t('connect.doneBtn')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      backgroundColor: 'rgba(0,0,0,0.75)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '16px',
    }}>
      <div style={{
        backgroundColor: '#0d1117',
        border: '1px solid rgba(212,175,55,0.25)',
        borderRadius: '12px',
        padding: '28px 24px 24px',
        width: '100%',
        maxWidth: '420px',
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
          <div style={{
            width: '40px', height: '40px', borderRadius: '8px', flexShrink: 0,
            backgroundColor: 'rgba(71,101,241,0.1)',
            border: '1px solid rgba(71,101,241,0.2)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="18" height="11" viewBox="0 0 40 25" fill="none">
              <path d="M8.19 4.88C13.45 -0.38 22.05 -0.38 27.31 4.88L27.93 5.50C28.21 5.78 28.21 6.22 27.93 6.50L25.76 8.67C25.62 8.81 25.39 8.81 25.25 8.67L24.39 7.81C20.77 4.19 14.73 4.19 11.11 7.81L10.19 8.73C10.05 8.87 9.82 8.87 9.68 8.73L7.51 6.56C7.23 6.28 7.23 5.84 7.51 5.56L8.19 4.88ZM31.77 9.38L33.70 11.31C33.98 11.59 33.98 12.03 33.70 12.31L24.51 21.50C24.23 21.78 23.79 21.78 23.51 21.50L17.08 15.07C17.01 15.00 16.89 15.00 16.82 15.07L10.39 21.50C10.11 21.78 9.67 21.78 9.39 21.50L0.20 12.31C-0.08 12.03 -0.08 11.59 0.20 11.31L2.13 9.38C2.41 9.10 2.85 9.10 3.13 9.38L9.56 15.81C9.63 15.88 9.75 15.88 9.82 15.81L16.25 9.38C16.53 9.10 16.97 9.10 17.25 9.38L23.68 15.81C23.75 15.88 23.87 15.88 23.94 15.81L30.37 9.38C30.65 9.10 31.09 9.10 31.37 9.38H31.77Z" fill="rgba(71,101,241,0.8)" />
            </svg>
          </div>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: '14px', fontWeight: '600', color: '#f0f4f8' }}>
              {t('connect.dappRequest')}
            </p>
            <p style={{ margin: '2px 0 0', fontSize: '11px', color: originCheck.known ? '#7c93b5' : '#4a5568', fontFamily: 'IBM Plex Mono, monospace', wordBreak: 'break-all' }}>
              {originCheck.origin}
            </p>
            <p style={{ margin: '2px 0 0', fontSize: '10px', color: RISK_COLOR[originCheck.level] }}>
              {originCheck.level === 'safe' ? '✓' : originCheck.level === 'danger' ? '⛔' : '•'} {originCheck.label}
            </p>
          </div>
        </div>

        {/* El dominio no cuadra o está denunciado: se dice antes que nada más */}
        {originCheck.warn && (
          <div style={{
            padding: '9px 12px', marginBottom: '14px',
            backgroundColor: 'rgba(252,129,129,0.08)',
            border: '1px solid rgba(252,129,129,0.3)',
            borderRadius: '6px',
            fontSize: '11px', color: '#fc8181', lineHeight: 1.5,
          }}>
            ⛔ {originCheck.warn}
          </div>
        )}

        {/* Method badge */}
        <div style={{
          display: 'inline-flex', alignItems: 'center',
          padding: '3px 9px', marginBottom: '16px',
          backgroundColor: 'rgba(212,175,55,0.06)',
          border: '1px solid rgba(212,175,55,0.2)',
          borderRadius: '4px',
        }}>
          <span style={{ fontSize: '11px', color: '#D4AF37', fontFamily: 'IBM Plex Mono, monospace', letterSpacing: '0.03em' }}>
            {method}
          </span>
        </div>

        {/* Content */}
        <div style={{
          backgroundColor: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.06)',
          borderRadius: '8px',
          padding: '14px',
          marginBottom: errorMsg ? '12px' : '20px',
          fontSize: '12px',
          fontFamily: 'IBM Plex Mono, monospace',
          color: '#8892a4',
          lineHeight: 1.7,
          // Un payload EIP-712 puede traer decenas de campos, y ahora se enseñan
          // todos. El panel scrollea por dentro para que los botones de firmar y
          // rechazar no se vayan de la pantalla.
          maxHeight: '44vh',
          overflowY: 'auto',
        }}>
          {txData && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                <span style={{ color: '#4a5568' }}>{t('connect.to')}</span>
                <ExplorerAddress addr={txData.to ?? ''} explorerBase={network.blockExplorer.url} />
              </div>
              <div style={{ height: '1px', backgroundColor: 'rgba(255,255,255,0.04)', margin: '8px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#4a5568' }}>{t('connect.value')}</span>
                <span style={{ color: '#f0f4f8' }}>{formatValue(txData.value, network.nativeToken.symbol)}</span>
              </div>
              {risks[0] && (
                <>
                  <div style={{ height: '1px', backgroundColor: 'rgba(255,255,255,0.04)', margin: '8px 0' }} />
                  <CallRow risk={risks[0]} explorerBase={network.blockExplorer.url} t={t} feeNote={feeNotes[0]} />
                  {approveEditor(0)}
                </>
              )}
            </>
          )}

          {sendCalls && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', marginBottom: '4px' }}>
                <span style={{ color: '#4a5568' }}>
                  Batch · {atomicMode ? 'ATÓMICO' : 'SECUENCIAL'}
                </span>
                <span style={{ color: '#f0f4f8' }}>
                  {seqMode
                    ? `Paso ${seqIndex + 1} de ${allCalls.length}`
                    : `${allCalls.length} acción(es)`}
                </span>
              </div>
              {seqMode
                ? (risks[seqIndex] && <>{<CallRow risk={risks[seqIndex]} explorerBase={network.blockExplorer.url} t={t} feeNote={feeNotes[seqIndex]} />}{approveEditor(seqIndex)}</>)
                : risks.map((r, i) => <div key={i}><CallRow index={i} risk={r} explorerBase={network.blockExplorer.url} t={t} feeNote={feeNotes[i]} />{approveEditor(i)}</div>)}
            </>
          )}

          {signMessage && msgRisk && (
            <>
              <div style={{ color: '#4a5568', fontSize: '10px', marginBottom: '6px' }}>
                {t('connect.messagePanelTitle')}
              </div>
              {msgRisk.siwe && (
                <div style={{ marginBottom: '8px', fontSize: '11px', wordBreak: 'break-all' }}>
                  <span style={{ color: '#8892a4' }}>{t('connect.siweFor')} </span>
                  <span style={{ color: '#f0f4f8' }}>{msgRisk.siwe.domain}</span>
                  <span style={{ color: msgRisk.siwe.match === 'match' ? RISK_COLOR.safe : msgRisk.siwe.match === 'mismatch' ? RISK_COLOR.danger : RISK_COLOR.caution }}>
                    {' · '}{msgRisk.siwe.match === 'match' ? `✓ ${t('connect.siweMatch')}`
                      : msgRisk.siwe.match === 'mismatch' ? `⛔ ${t('connect.siweMismatch')}`
                      : `• ${t('connect.siweUnverified')}`}
                  </span>
                </div>
              )}
              <div style={{
                wordBreak: 'break-all', whiteSpace: 'pre-wrap',
                color: msgRisk.raw ? '#D4AF37' : '#f0f4f8',
              }}>
                {msgRisk.text}
              </div>
              {msgRisk.warn && (
                <div style={{ marginTop: '8px', color: RISK_COLOR[msgRisk.level], fontSize: '10px', lineHeight: 1.5 }}>
                  ⚠️ {msgRisk.warn}
                </div>
              )}
            </>
          )}

          {typedRisk && !txData && !signMessage && (
            <>
              <div style={{ color: '#e8edf4', fontSize: '12px', fontWeight: 600, marginBottom: '8px' }}>
                {RISK_DOT[typedRisk.level]} {typedRisk.title}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#4a5568', fontSize: '10px' }}>{t('connect.signType')}</span>
                <span style={{ color: '#8892a4', fontSize: '11px' }}>{typedRisk.primaryType}</span>
              </div>
              {typedRisk.domainName && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                  <span style={{ color: '#4a5568', fontSize: '10px' }}>{t('connect.signApp')}</span>
                  <span style={{ color: '#8892a4', fontSize: '11px' }}>{typedRisk.domainName}</span>
                </div>
              )}
              {typedRisk.verifyingContract && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <span style={{ color: '#4a5568', fontSize: '10px' }}>{t('connect.signContract')}</span>
                  <ExplorerAddress addr={typedRisk.verifyingContract} explorerBase={network.blockExplorer.url} />
                </div>
              )}

              <div style={{ height: '1px', backgroundColor: 'rgba(255,255,255,0.04)', margin: '10px 0 8px' }} />
              <div style={{ color: '#4a5568', fontSize: '10px', marginBottom: '2px' }}>
                {t('connect.signPanelTitle')}
              </div>
              {typedRisk.rows.map((r, i) => (
                <div key={`${r.label}-${i}`} style={{
                  display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap',
                  padding: '4px 0',
                  borderTop: i > 0 ? '1px solid rgba(255,255,255,0.03)' : undefined,
                }}>
                  <span style={{ color: '#4a5568', fontSize: '10px', minWidth: 0 }}>
                    {r.hint && <span style={{ color: '#8892a4' }}>{r.hint} · </span>}
                    {r.label}
                  </span>
                  <span style={{
                    color: r.level ? RISK_COLOR[r.level] : '#f0f4f8', fontSize: '11px',
                    wordBreak: 'break-all', textAlign: 'right', minWidth: 0,
                  }}>
                    {r.value}
                    {r.note && <span style={{ color: '#4a5568' }}> · {r.note}</span>}
                  </span>
                </div>
              ))}
              {typedRisk.warn && (
                <div style={{ marginTop: '8px', color: RISK_COLOR[typedRisk.level], fontSize: '10px', lineHeight: 1.5 }}>
                  ⚠️ {typedRisk.warn}
                </div>
              )}
              {typedRisk.info && (
                <div style={{ marginTop: '8px', color: '#8892a4', fontSize: '10px', lineHeight: 1.5 }}>
                  ℹ️ {typedRisk.info}
                </div>
              )}
            </>
          )}
        </div>

        {/* Avanzado: editor de gas (estilo MetaMask) — solo en operaciones con tx */}
        {isTxMethod && (
          <div style={{ marginBottom: '14px' }}>
            <button
              onClick={() => setShowAdvanced((v) => !v)}
              disabled={loading}
              style={{
                background: 'none', border: 'none', color: '#8892a4', fontSize: '11px',
                cursor: loading ? 'not-allowed' : 'pointer', padding: '4px 0',
                fontFamily: 'IBM Plex Mono, monospace',
              }}
            >
              {showAdvanced ? '▾' : '▸'} Avanzado (gas)
            </button>
            {showAdvanced && (
              <div style={{
                marginTop: '6px', padding: '12px',
                backgroundColor: 'rgba(255,255,255,0.02)',
                border: '1px solid rgba(255,255,255,0.06)', borderRadius: '8px',
                display: 'flex', flexDirection: 'column', gap: '8px',
              }}>
                <GasInput label="Max fee (gwei)" value={gasMaxFee} disabled={loading}
                  onChange={(v) => { setGasEdited(true); setGasMaxFee(v) }} />
                <GasInput label="Priority (gwei)" value={gasPriority} disabled={loading}
                  onChange={(v) => { setGasEdited(true); setGasPriority(v) }} />
                <GasInput label="Gas limit" value={gasLimit} disabled={loading}
                  onChange={(v) => { setGasEdited(true); setGasLimit(v) }} />
                {(() => {
                  let prefund: bigint | null = null
                  try { prefund = userOpTotalGas(walletAddress, BigInt(gasLimit || '0')) * parseGwei(gasMaxFee || '0') } catch { prefund = null }
                  const exceeds = prefund !== null && walletBalance !== null && prefund > walletBalance
                  return (
                    <div style={{ marginTop: '2px', fontSize: '10px', color: exceeds ? '#fc8181' : '#4a5568', lineHeight: 1.6 }}>
                      Prefund estimado: ~{prefund !== null ? formatNative(prefund, network.nativeToken.symbol) : '—'}
                      {walletBalance !== null && <> · saldo: {formatNative(walletBalance, network.nativeToken.symbol)}</>}
                      {exceeds && (
                        <div style={{ color: '#fc8181', marginTop: '3px' }}>
                          ⚠️ El prefund supera tu saldo: la operación fallará. Baja el gas limit o el max fee.
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>
            )}
          </div>
        )}

        {/* La red pedida no sirve: se dice ANTES de ofrecer el botón */}
        {blocked && (
          <div style={{
            padding: '10px 12px', marginBottom: '16px',
            backgroundColor: 'rgba(252,129,129,0.06)',
            border: '1px solid rgba(252,129,129,0.25)',
            borderRadius: '6px', fontSize: '11px', color: '#fc8181', lineHeight: 1.5,
          }}>
            ⛔ {unsupportedChain
              ? t('connect.chainUnsupported', { id: requestedId })
              : deployedOn.length
                ? t('connect.walletNotHere', { net: network.name, where: deployedOn.join(', ') })
                : t('connect.walletNotHereNowhere', { net: network.name })}
            {!unsupportedChain && (
              <div style={{ marginTop: '6px', color: '#8892a4' }}>{t('connect.walletNotHereHow', { net: network.name })}</div>
            )}
          </div>
        )}

        {quantumBlindTyped && !errorMsg && (
          <div style={{
            padding: '8px 12px', marginBottom: '16px',
            backgroundColor: 'rgba(237,137,54,0.08)',
            border: '1px solid rgba(237,137,54,0.35)',
            borderRadius: '5px', fontSize: '11px', color: '#ed8936', lineHeight: 1.5,
          }}>
            {t('quantum.blindTypedNotice')}
          </div>
        )}

        {quantumPermitHint && !errorMsg && (
          <div style={{
            padding: '8px 12px', marginBottom: '16px',
            backgroundColor: 'rgba(212,175,55,0.06)',
            border: '1px solid rgba(212,175,55,0.25)',
            borderRadius: '5px', fontSize: '11px', color: '#D4AF37', lineHeight: 1.5,
          }}>
            {t('quantum.permitHint')}
          </div>
        )}

        {/* Error (or, for a quantum wallet, what its device cannot sign) */}
        {(errorMsg || quantumRefusal) && (
          <div style={{
            padding: '8px 12px', marginBottom: '16px',
            backgroundColor: 'rgba(252,129,129,0.06)',
            border: '1px solid rgba(252,129,129,0.2)',
            borderRadius: '5px',
            fontSize: '11px', color: '#fc8181', fontFamily: 'IBM Plex Mono, monospace',
            wordBreak: 'break-word',
          }}>
            {errorMsg || quantumRefusal}
          </div>
        )}

        {/* Gate de riesgo: si hay una call peligrosa, hay que marcar el checkbox */}
        {needsAck && (
          <label style={{
            display: 'flex', alignItems: 'flex-start', gap: '8px',
            padding: '10px 12px', marginBottom: '14px',
            backgroundColor: 'rgba(252,129,129,0.06)',
            border: '1px solid rgba(252,129,129,0.25)',
            borderRadius: '6px',
            fontSize: '11px', color: '#fc8181', lineHeight: 1.5, cursor: 'pointer',
          }}>
            <input
              type="checkbox"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
              style={{ marginTop: '2px', accentColor: '#fc8181' }}
            />
            <span>
              ⚠️ {ackReasons.join(' ')} {t('connect.ackAssume')}
            </span>
          </label>
        )}

        {/* Actions */}
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={onReject}
            disabled={loading}
            style={{
              flex: 1, padding: '11px 0',
              backgroundColor: 'transparent',
              border: '1px solid rgba(252,129,129,0.25)',
              borderRadius: '6px',
              color: '#fc8181',
              fontSize: '13px', fontWeight: '500',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.5 : 1,
              transition: 'opacity 0.15s',
            }}
          >
            {t('connect.reject')}
          </button>

          <button
            onClick={handleApprove}
            disabled={loading || blocked || !!quantumRefusal || (needsAck && !ack)}
            style={{
              flex: 1, padding: '11px 0',
              backgroundColor: (loading || blocked || (needsAck && !ack)) ? 'rgba(212,175,55,0.4)' : '#D4AF37',
              border: 'none',
              borderRadius: '6px',
              color: '#000',
              fontSize: '13px', fontWeight: '600',
              cursor: (loading || blocked || (needsAck && !ack)) ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px',
              transition: 'opacity 0.15s',
            }}
          >
            {loading ? (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s linear infinite' }}>
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                </svg>
                {loadingMsg || t('connect.processing')}
              </>
            ) : (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {seqMode
                  ? (quantum ? `${t('quantum.signWithDevice')} · ${seqIndex + 1}/${allCalls.length}` : t('connect.signNumber', { n: seqIndex + 1 }))
                  : quantum ? t('quantum.signWithDevice') : t('connect.approveWithFaceId')}
              </>
            )}
          </button>
        </div>

        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    </div>
  )
}
