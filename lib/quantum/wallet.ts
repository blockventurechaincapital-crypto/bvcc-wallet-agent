'use client'
import { useMemo, useSyncExternalStore } from 'react'
import { getAddress, hashStruct, hashTypedData, isAddress, type Address, type Hex, type PublicClient } from 'viem'
import type { NetworkConfig } from '../networks'
import {
  ENTRY_POINT_V09, MAX_CALL_DATA_BYTES, MAX_PERMIT_BATCH, PERMIT2_ADDRESS, TYPED_KIND, bindingDigest, bindingRows, bytesToHex, cloneAddress,
  contactNameOk, contactRows, contactsScreens,
  encodeEip712Type, encodeTypedDataSignature, encodeUserOpSignature, hexToBytes, messageScreens, packMessageRequest, packTypedRequest,
  reviewMessageRequest, reviewTypedRequest, typedScreens,
} from './eth.js'
import { userOpPreview } from './onchain.js'
import { verifyOnchainSignature } from './verify.js'
import {
  QuantumDeviceError, asDeviceError, currentDevice, deviceBlindSigning, deviceBlindTypedData, deviceContacts, deviceFor, rememberDeviceContact,
} from './device'
import { quantumGeneration } from './contracts'

/**
 * The BVCC Quantum Wallet as an owner of an ERC-4337 account: which wallet is active, the gas
 * its UserOperations need, and signing them (and the wallet binding) on the USB device.
 */

// ── The active quantum wallet ─────────────────────────────────────────────────

const STORAGE_KEY = 'bvcc_quantum_wallet'

export type QuantumWalletRecord = {
  wallet: Address
  /** keccak256 of the owner public key. */
  keyHash: Hex
  /** SHA-256 of the owner public key (hex, no 0x): what the device shows. */
  fingerprint: string
  factory: Address
  implementation: Address
}

const HEX32 = /^0x[0-9a-fA-F]{64}$/

/** What is stored is not to be trusted blindly (an old build, a hand edit): anything off is none. */
function parseRecord(raw: string | null): QuantumWalletRecord | null {
  try {
    const r = JSON.parse(raw ?? 'null') as Partial<QuantumWalletRecord> | null
    if (!r || !isAddress(r.wallet ?? '') || !isAddress(r.factory ?? '') || !isAddress(r.implementation ?? '')
      || !HEX32.test(r.keyHash ?? '') || !/^[0-9a-f]{64}$/.test(r.fingerprint ?? '')) return null
    return r as QuantumWalletRecord
  } catch {
    return null
  }
}

function readRaw(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem(STORAGE_KEY)
}

export function loadQuantumWallet(): QuantumWalletRecord | null {
  return parseRecord(readRaw())
}

/** The stored quantum wallet, if it is `wallet`. */
export function quantumWalletFor(wallet: string | null | undefined): QuantumWalletRecord | null {
  const r = loadQuantumWallet()
  return r && wallet && r.wallet.toLowerCase() === wallet.toLowerCase() ? r : null
}

const recordListeners = new Set<() => void>()
function notifyRecord() {
  for (const l of recordListeners) l()
}
function subscribeRecord(l: () => void) {
  recordListeners.add(l)
  window.addEventListener('storage', l)
  return () => {
    recordListeners.delete(l)
    window.removeEventListener('storage', l)
  }
}

/** The stored quantum wallet (null on the server and while there is none), kept current. */
export function useQuantumWalletRecord(): QuantumWalletRecord | null {
  // The raw string is the snapshot: it compares by value, a parsed object would not.
  const raw = useSyncExternalStore(subscribeRecord, readRaw, () => null)
  return useMemo(() => parseRecord(raw), [raw])
}

/** Makes `record` the active wallet. The passkey credential goes: it belongs to another wallet. */
export function enterQuantumWallet(record: QuantumWalletRecord): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...record, wallet: getAddress(record.wallet) }))
  localStorage.removeItem('bvcc_wallet_credential')
  localStorage.setItem('bvcc_active_wallet', getAddress(record.wallet))
  notifyRecord()
}

export function forgetQuantumWallet(): void {
  localStorage.removeItem(STORAGE_KEY)
  notifyRecord()
}

// ── Gas ───────────────────────────────────────────────────────────────────────

/**
 * Verification gas of a quantum wallet's UserOperation. ML-DSA-65 verification on-chain needs
 * 3,789,062 at least (BVCC_Quantum_Wallet_Account/evidence/gas-report-v0.7.json); a passkey
 * needs 400,000. The EntryPoint reserves (verification + call + preVerification) x maxFeePerGas
 * from the wallet up front, so the prefund is about nine times a passkey wallet's.
 */
export const QUANTUM_VERIFICATION_GAS = 3_900_000n
/**
 * Covers quantumPreVerificationFloor (lib/quantum/contracts.ts) for a 3,424-byte signature and
 * 4,096 bytes of callData, all of it non-zero: 154,396 (a typical send, about 91,000). The wallet
 * pays preVerificationGas in full, so only longer operations ask for more (signerGas).
 */
export const QUANTUM_PREVERIFICATION_GAS = 165_000n

/**
 * The verification and preVerification gas for `wallet`'s signer: the device's or the passkey's.
 * `callData`: the operation's, when it may be long (dApps); the device signs up to 8 KB.
 */
export function signerGas(
  wallet: string | null | undefined,
  passkey: { verification: bigint; preVerification: bigint },
  callData: Hex = '0x',
): { verification: bigint; preVerification: bigint } {
  if (!quantumWalletFor(wallet)) return passkey
  const beyond4K = Math.max(0, (callData.length - 2) / 2 - 4096)
  return { verification: QUANTUM_VERIFICATION_GAS, preVerification: QUANTUM_PREVERIFICATION_GAS + 16n * BigInt(beyond4K) }
}

// ── What the device is showing ────────────────────────────────────────────────

/** `tone` (eth.js TONE): 1 a contact's name, 2 what reaches this wallet, 3 the dApp's own text. */
export type DeviceScreen = { title: string; rows: { text: string; warn: boolean; tone?: number }[] }

/**
 * The request the device is reviewing, so the app can show the same screens next to it.
 * `stage`: preparing → review (waiting for NEXT / APPROVE on the device) → verifying.
 */
export type SigningPrompt = {
  /** bind: wallet creation; uop: an operation; msg: a message (dApp sign-in); typed: a permit;
   *  contact: saving a contact on the device. */
  kind: 'bind' | 'uop' | 'msg' | 'typed' | 'contact'
  stage: 'preparing' | 'review' | 'verifying'
  screens: DeviceScreen[]
}

let prompt: SigningPrompt | null = null
const promptListeners = new Set<() => void>()
function setPrompt(p: SigningPrompt | null) {
  prompt = p
  for (const l of promptListeners) l()
}
function subscribePrompt(l: () => void) {
  promptListeners.add(l)
  return () => { promptListeners.delete(l) }
}
export function useSigningPrompt(): SigningPrompt | null {
  return useSyncExternalStore(subscribePrompt, () => prompt, () => null)
}

// ── Signing ───────────────────────────────────────────────────────────────────

/**
 * The device signs up to 8 KB of callData (firmware 1.1.0; 4 KB before). A dApp swap that
 * carries a Permit2 signature of this wallet, an ERC-1271 one of about 3.5 KB, fits.
 */
export function assertCallDataFits(callData: Hex): void {
  if ((callData.length - 2) / 2 > MAX_CALL_DATA_BYTES) {
    throw new QuantumDeviceError('CALLDATA_TOO_LARGE', 'callData exceeds the device limit of 8 KB.')
  }
}

export type UnsignedUserOp = {
  sender: Address
  nonce: bigint
  initCode: Hex
  callData: Hex
  accountGasLimits: Hex
  preVerificationGas: bigint
  gasFees: Hex
  paymasterAndData: Hex
}

function reviewError(error: unknown): QuantumDeviceError {
  const message = error instanceof Error ? error.message : String(error)
  // userOpPreview prefixes the firmware's ERROR code: "UNSUPPORTED_CALL: ...".
  const m = /^([A-Z_]+): (.*)$/.exec(message)
  return m ? new QuantumDeviceError(m[1], m[2]) : new QuantumDeviceError('REQUEST_FORMAT', message)
}

/**
 * Has the device sign `userOp` and returns userOp.signature = abi.encode(uint48 validUntil, bytes).
 *
 * The app applies the device's own review rules first (lib/quantum/eth.js), so an operation
 * the device would refuse fails here with the device's error code, before anything reaches it.
 * The request also has to reproduce `userOpHash`, which the caller read from the EntryPoint:
 * the device signs exactly what the network will check. Its signature is verified here before
 * it is returned.
 */
export async function signUserOpOnDevice(opts: {
  client: PublicClient
  network: NetworkConfig
  record: QuantumWalletRecord
  userOp: UnsignedUserOp
  userOpHash: Hex
  /** The chain's clock (latest block timestamp) and the signature's expiry, in seconds. */
  chainNow: number
  validUntil: number
}): Promise<Hex> {
  const { network, record, userOp, userOpHash, chainNow, validUntil } = opts
  if (!quantumGeneration(network, record.implementation, record.factory)) {
    throw new QuantumDeviceError('UNSUPPORTED_CHAIN', 'This quantum wallet does not exist on the selected network.')
  }
  if (userOp.sender.toLowerCase() !== record.wallet.toLowerCase()) {
    throw new QuantumDeviceError('REQUEST_FORMAT', 'The operation is not for the active quantum wallet.')
  }
  if (userOp.initCode !== '0x' || userOp.paymasterAndData !== '0x') {
    throw new QuantumDeviceError('REQUEST_FORMAT', 'The device signs operations of deployed wallets without a paymaster.')
  }
  assertCallDataFits(userOp.callData)
  setPrompt({ kind: 'uop', stage: 'preparing', screens: [] })
  try {
    const serial = await deviceFor(record.keyHash)
    const device = currentDevice()
    if (!device) throw new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.')
    const request = {
      kind: 'BVCC-UOP-v1',
      chainId: network.chainId,
      entryPoint: ENTRY_POINT_V09,
      factory: record.factory,
      implementation: record.implementation,
      sender: record.wallet,
      nonce: userOp.nonce.toString(),
      callData: userOp.callData,
      accountGasLimits: userOp.accountGasLimits,
      preVerificationGas: userOp.preVerificationGas.toString(),
      gasFees: userOp.gasFees,
      validUntil,
      userOpHash,
    }
    let preview
    try {
      // The chain's clock, not this computer's: validUntil is counted from it.
      // With blind signing on, the device accepts calls it cannot decode; the app follows it.
      preview = userOpPreview(request, device.publicKey, chainNow, { blind: deviceBlindSigning() })
    } catch (error) {
      throw reviewError(error)
    }
    if (preview.blocked) throw new QuantumDeviceError('INVALID_EXPIRY', preview.blocked)
    setPrompt({ kind: 'uop', stage: 'review', screens: preview.screens })
    const { signature } = await serial.signUserOp(preview.packed, preview.expected)
    setPrompt({ kind: 'uop', stage: 'verifying', screens: preview.screens })
    if (!verifyOnchainSignature(device.publicKey, preview.review.digest, signature)) {
      throw new QuantumDeviceError('VERIFY_FAILED', 'The device returned a signature that does not verify. Nothing was sent.')
    }
    return bytesToHex(encodeUserOpSignature(BigInt(validUntil), signature)) as Hex
  } catch (error) {
    throw asDeviceError(error)
  } finally {
    setPrompt(null)
  }
}

/** The wallet a device key gets from a quantum factory (computed locally, as the device does). */
export function quantumWalletAddress(factory: Address, implementation: Address, keyHash: Hex): Address {
  return getAddress(cloneAddress(factory, implementation, hexToBytes(keyHash)))
}

/**
 * Has the device sign the wallet binding (the factory's createWallet needs it). The device
 * derives the wallet from its own key and shows it; the reply must name the same wallet.
 */
export async function bindOnDevice(opts: { factory: Address; implementation: Address; keyHash: Hex }): Promise<Hex> {
  const { factory, implementation, keyHash } = opts
  setPrompt({ kind: 'bind', stage: 'preparing', screens: [] })
  try {
    const serial = await deviceFor(keyHash)
    const device = currentDevice()
    if (!device) throw new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.')
    const wallet = quantumWalletAddress(factory, implementation, keyHash)
    let rows: DeviceScreen['rows']
    try {
      rows = bindingRows(wallet, factory, implementation, device.fingerprint)
    } catch {
      throw new QuantumDeviceError('UNSUPPORTED_ACCOUNT', 'The device does not sign for this account logic.')
    }
    const screens = [{ title: 'CREATE WALLET', rows }]
    setPrompt({ kind: 'bind', stage: 'review', screens })
    const { signature } = await serial.bind(factory, implementation, { wallet, publicKeyHash: keyHash })
    setPrompt({ kind: 'bind', stage: 'verifying', screens })
    if (!verifyOnchainSignature(device.publicKey, bindingDigest(wallet, hexToBytes(keyHash)), signature)) {
      throw new QuantumDeviceError('VERIFY_FAILED', 'The device returned a binding signature that does not verify.')
    }
    return bytesToHex(signature) as Hex
  } catch (error) {
    throw asDeviceError(error)
  } finally {
    setPrompt(null)
  }
}

// ── Contacts on the device (firmware 1.3.3) ──────────────────────────────────

/**
 * Proposes `address` as a contact named `name` to the device that owns `record`. The device shows
 * the name and the full address (SAVE CONTACT, the same rows as here) and stores the contact only
 * after HOLD SAVE; from then on its review screens show "Contact: <name>" under that address.
 */
export async function saveContactOnDevice(opts: { record: QuantumWalletRecord; address: string; name: string }): Promise<void> {
  const { record, address, name } = opts
  if (!isAddress(address) || /^0x0{40}$/i.test(address)) throw new QuantumDeviceError('REQUEST_FORMAT', 'Invalid address.')
  if (!contactNameOk(name)) throw new QuantumDeviceError('CONTACT_NAME', 'Invalid contact name.')
  if (address.toLowerCase() === record.wallet.toLowerCase()) {
    throw new QuantumDeviceError('CONTACT_SELF', 'This is the wallet\'s own address.')
  }
  setPrompt({ kind: 'contact', stage: 'preparing', screens: [] })
  try {
    const serial = await deviceFor(record.keyHash) // reads the device's contacts again
    const current = deviceContacts() ?? []
    const same = current.find((c) => c.address.toLowerCase() === address.toLowerCase())
    if (current.some((c) => c.name.toLowerCase() === name.toLowerCase() && c !== same)) {
      throw new QuantumDeviceError('CONTACT_NAME_TAKEN', 'Another address on the device has this name.')
    }
    if (!same && current.length >= 32) throw new QuantumDeviceError('CONTACTS_FULL', 'The device holds 32 contacts at most.')
    const screens = [{ title: 'SAVE CONTACT', rows: contactRows(address, name, same && same.name !== name ? same.name : null) }]
    setPrompt({ kind: 'contact', stage: 'review', screens })
    await serial.addContact(getAddress(address), name)
    rememberDeviceContact(address, name)
  } catch (error) {
    throw asDeviceError(error)
  } finally {
    setPrompt(null)
  }
}

/**
 * Proposes several contacts at once (firmware 1.3.4): the device shows them all, three a screen (SAVE
 * CONTACTS, the same rows as here), and stores them only after one HOLD SAVE.
 */
export async function saveContactsOnDevice(opts: { record: QuantumWalletRecord; list: { address: string; name: string }[] }): Promise<void> {
  const { record, list } = opts
  if (list.length < 1 || list.length > 32) throw new QuantumDeviceError('REQUEST_FORMAT', '1 to 32 contacts.')
  for (const c of list) {
    if (!isAddress(c.address) || /^0x0{40}$/i.test(c.address)) throw new QuantumDeviceError('REQUEST_FORMAT', 'Invalid address.')
    if (!contactNameOk(c.name)) throw new QuantumDeviceError('CONTACT_NAME', 'Invalid contact name.')
    if (c.address.toLowerCase() === record.wallet.toLowerCase()) throw new QuantumDeviceError('CONTACT_SELF', 'This is the wallet\'s own address.')
  }
  setPrompt({ kind: 'contact', stage: 'preparing', screens: [] })
  try {
    const serial = await deviceFor(record.keyHash) // reads the device's contacts again
    const current = deviceContacts() ?? []
    const entries = list.map((c) => {
      const same = current.find((k) => k.address.toLowerCase() === c.address.toLowerCase())
      return { address: getAddress(c.address), name: c.name, replaces: same && same.name !== c.name ? same.name : null }
    })
    const screens = contactsScreens(entries)
    setPrompt({ kind: 'contact', stage: 'review', screens })
    await serial.addContacts(entries.map(({ address, name }) => ({ address, name })))
    for (const e of entries) rememberDeviceContact(e.address, e.name)
  } catch (error) {
    throw asDeviceError(error)
  } finally {
    setPrompt(null)
  }
}

// ── Messages and permits for dApps (ERC-1271 / ERC-7739) ───────

/**
 * Has the device sign a personal_sign message for `record`'s wallet and returns the ERC-1271
 * signature (the raw ML-DSA-65 signature: ERC-7739 PersonalSign needs nothing else). The device
 * shows the full text and builds the ERC-7739 digest from its own key; the app computes the same
 * digest (lib/quantum/eth.js) and verifies the signature against it before returning it.
 */
export async function signMessageOnDevice(opts: {
  network: NetworkConfig
  record: QuantumWalletRecord
  message: Uint8Array
}): Promise<Hex> {
  const { network, record, message } = opts
  const generation = quantumGeneration(network, record.implementation, record.factory)
  if (!generation) throw new QuantumDeviceError('UNSUPPORTED_CHAIN', 'This quantum wallet does not exist on the selected network.')
  setPrompt({ kind: 'msg', stage: 'preparing', screens: [] })
  try {
    const serial = await deviceFor(record.keyHash)
    const device = currentDevice()
    if (!device) throw new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.')
    const request = {
      kind: 'BVCC-MSG-v1', chainId: network.chainId, factory: record.factory, implementation: record.implementation,
      message: bytesToHex(message),
    }
    let review
    try {
      review = reviewMessageRequest(request, device.publicKey)
    } catch (error) {
      throw new QuantumDeviceError('REQUEST_FORMAT', error instanceof Error ? error.message : String(error))
    }
    if (review.wallet.toLowerCase() !== record.wallet.toLowerCase()) {
      throw new QuantumDeviceError('WRONG_DEVICE', 'The connected device does not own this wallet.')
    }
    const screens = messageScreens(review)
    setPrompt({ kind: 'msg', stage: 'review', screens })
    const { signature } = await serial.signMessage(packMessageRequest(request), {
      wallet: review.wallet, digest: bytesToHex(review.digest),
    })
    setPrompt({ kind: 'msg', stage: 'verifying', screens })
    if (!verifyOnchainSignature(device.publicKey, review.digest, signature)) {
      throw new QuantumDeviceError('VERIFY_FAILED', 'The device returned a signature that does not verify. Nothing was sent.')
    }
    return bytesToHex(signature) as Hex
  } catch (error) {
    throw asDeviceError(error)
  } finally {
    setPrompt(null)
  }
}

type TypedField = { name: string; type: string }
export type TypedDataInput = {
  domain?: Record<string, unknown>
  types?: Record<string, TypedField[]>
  primaryType?: string
  message?: Record<string, unknown>
}

const PERMIT2_SINGLE_FIELDS = [['details', 'PermitDetails'], ['spender', 'address'], ['sigDeadline', 'uint256']]
const PERMIT2_DETAILS_FIELDS = [['token', 'address'], ['amount', 'uint160'], ['expiration', 'uint48'], ['nonce', 'uint48']]
const PERMIT2_BATCH_FIELDS = [['details', 'PermitDetails[]'], ['spender', 'address'], ['sigDeadline', 'uint256']]
const PERMIT_2612_FIELDS = [['owner', 'address'], ['spender', 'address'], ['value', 'uint256'], ['nonce', 'uint256'], ['deadline', 'uint256']]

function sameFields(fields: TypedField[] | undefined, expected: string[][]): boolean {
  return !!fields && fields.length === expected.length
    && fields.every((f, i) => f.name === expected[i][0] && f.type === expected[i][1])
}

const UNSUPPORTED_TYPED = 'The device signs only Permit2 PermitSingle and PermitBatch and EIP-2612 Permit typed data.'

/** The BVCC-TYPED-v1 request for a dApp's EIP-712 data, if it is one of the permits the device decodes. */
export function typedRequestFor(td: TypedDataInput, chainId: number, record: QuantumWalletRecord) {
  const domain = td.domain ?? {}
  const types = td.types ?? {}
  const message = td.message ?? {}
  const base = { kind: 'BVCC-TYPED-v1', chainId, factory: record.factory, implementation: record.implementation }
  if (Number(domain.chainId) !== chainId) {
    throw new QuantumDeviceError('UNSUPPORTED_CHAIN', 'The permit is for another network than the selected one.')
  }
  if (td.primaryType === 'PermitSingle' && domain.name === 'Permit2' && domain.version === undefined
    && String(domain.verifyingContract ?? '').toLowerCase() === PERMIT2_ADDRESS
    && sameFields(types.PermitSingle, PERMIT2_SINGLE_FIELDS) && sameFields(types.PermitDetails, PERMIT2_DETAILS_FIELDS)) {
    const details = (message.details ?? {}) as Record<string, unknown>
    return {
      ...base, typedKind: TYPED_KIND.PERMIT2_SINGLE, token: String(details.token), amount: BigInt(String(details.amount)),
      expiration: BigInt(String(details.expiration)), nonce: BigInt(String(details.nonce)),
      spender: String(message.spender), sigDeadline: BigInt(String(message.sigDeadline)),
    }
  }
  if (td.primaryType === 'PermitBatch' && domain.name === 'Permit2' && domain.version === undefined
    && String(domain.verifyingContract ?? '').toLowerCase() === PERMIT2_ADDRESS
    && sameFields(types.PermitBatch, PERMIT2_BATCH_FIELDS) && sameFields(types.PermitDetails, PERMIT2_DETAILS_FIELDS)) {
    const list = Array.isArray(message.details) ? (message.details as Record<string, unknown>[]) : []
    if (list.length < 1 || list.length > MAX_PERMIT_BATCH) {
      throw new QuantumDeviceError('UNSUPPORTED_TYPED_DATA', `The device signs a PermitBatch of 1 to ${MAX_PERMIT_BATCH} tokens.`)
    }
    return {
      ...base, typedKind: TYPED_KIND.PERMIT2_BATCH,
      details: list.map((d) => ({
        token: String(d.token), amount: BigInt(String(d.amount)), expiration: BigInt(String(d.expiration)), nonce: BigInt(String(d.nonce)),
      })),
      spender: String(message.spender), sigDeadline: BigInt(String(message.sigDeadline)),
    }
  }
  if (td.primaryType === 'Permit' && typeof domain.name === 'string' && typeof domain.version === 'string'
    && typeof domain.verifyingContract === 'string' && sameFields(types.Permit, PERMIT_2612_FIELDS)) {
    if (String(message.owner).toLowerCase() !== record.wallet.toLowerCase()) {
      throw new QuantumDeviceError('UNSUPPORTED_TYPED_DATA', 'The permit is for another owner than this wallet.')
    }
    return {
      ...base, typedKind: TYPED_KIND.PERMIT_2612, token: domain.verifyingContract, name: domain.name,
      version: domain.version, spender: String(message.spender), value: BigInt(String(message.value)),
      nonce: BigInt(String(message.nonce)), deadline: BigInt(String(message.deadline)),
    }
  }
  throw new QuantumDeviceError('UNSUPPORTED_TYPED_DATA', UNSUPPORTED_TYPED)
}

/**
 * How the device signs a dApp's EIP-712 data: as one of the permits it decodes, or blind (kind 4,
 * only with BLIND TYPED DATA on, which the signer checks on the device). Throws what it refuses
 * either way: a domain for another network than the selected one, or a permit it cannot sign.
 */
export function typedSigningPlan(td: TypedDataInput, chainId: number, record: QuantumWalletRecord):
  { blind: false; request: ReturnType<typeof typedRequestFor> } | { blind: true } {
  const domainChain = td.domain?.chainId
  if (domainChain !== undefined && Number(domainChain) !== chainId) {
    throw new QuantumDeviceError('UNSUPPORTED_CHAIN', 'The typed data is for another network than the selected one.')
  }
  try {
    return { blind: false, request: typedRequestFor(td, chainId, record) }
  } catch (error) {
    const code = (error as { code?: unknown })?.code
    // Not a permit the device decodes (or a domain without chainId, which no permit has).
    if (code === 'UNSUPPORTED_TYPED_DATA' || (code === 'UNSUPPORTED_CHAIN' && domainChain === undefined)) return { blind: true }
    throw error
  }
}

/** The kind-4 request for EIP-712 data the device does not decode: its domain fields, type string and struct hash. */
function blindTypedRequestFor(td: TypedDataInput, chainId: number, record: QuantumWalletRecord) {
  const d = td.domain ?? {}
  const primaryType = String(td.primaryType ?? '')
  const types = Object.fromEntries(Object.entries(td.types ?? {}).filter(([name]) => name !== 'EIP712Domain'))
  if (!types[primaryType]) throw new QuantumDeviceError('UNSUPPORTED_TYPED_DATA', 'The typed data does not define its primary type.')
  const contentsHash = hashStruct({ data: td.message ?? {}, primaryType, types } as Parameters<typeof hashStruct>[0])
  return {
    kind: 'BVCC-TYPED-v1', typedKind: TYPED_KIND.BLIND, chainId, factory: record.factory, implementation: record.implementation,
    domain: {
      ...(typeof d.name === 'string' ? { name: d.name } : {}),
      ...(typeof d.version === 'string' ? { version: d.version } : {}),
      ...(d.chainId !== undefined ? { chainId: BigInt(d.chainId as number) } : {}),
      ...(typeof d.verifyingContract === 'string' ? { verifyingContract: d.verifyingContract } : {}),
      ...(typeof d.salt === 'string' ? { salt: d.salt } : {}),
    },
    contentsType: encodeEip712Type(primaryType, types),
    contentsHash,
  }
}

/**
 * Has the device sign a dApp's EIP-712 permit for `record`'s wallet and returns the ERC-1271
 * signature in the ERC-7739 TypedDataSign format (signature || appSeparator || contentsHash ||
 * contentsType || uint16 length). The app's reconstruction must hash to exactly what the dApp
 * will check (viem hashTypedData of its own data), or nothing is sent to the device.
 */
export async function signTypedOnDevice(opts: {
  network: NetworkConfig
  record: QuantumWalletRecord
  typedData: TypedDataInput
}): Promise<Hex> {
  const { network, record } = opts
  // Some dApps send domain.chainId as a string; viem then leaves it out of the domain hash.
  const typedData = opts.typedData.domain?.chainId === undefined ? opts.typedData
    : { ...opts.typedData, domain: { ...opts.typedData.domain, chainId: Number(opts.typedData.domain.chainId) } }
  const generation = quantumGeneration(network, record.implementation, record.factory)
  if (!generation) throw new QuantumDeviceError('UNSUPPORTED_CHAIN', 'This quantum wallet does not exist on the selected network.')
  const plan = typedSigningPlan(typedData, network.chainId, record)
  setPrompt({ kind: 'typed', stage: 'preparing', screens: [] })
  try {
    const serial = await deviceFor(record.keyHash) // reads the device's settings again
    const device = currentDevice()
    if (!device) throw new QuantumDeviceError('NOT_CONNECTED', 'Connect the BVCC Quantum Wallet.')
    if (plan.blind && !deviceBlindTypedData()) {
      throw new QuantumDeviceError('BLIND_TYPED_DATA_OFF', 'The device does not decode this typed data; turn on BLIND TYPED DATA to sign it blind.')
    }
    const request = plan.blind ? blindTypedRequestFor(typedData, network.chainId, record) : plan.request
    let review
    try {
      review = reviewTypedRequest(request, device.publicKey, { blindTyped: plan.blind })
    } catch (error) {
      throw new QuantumDeviceError('REQUEST_FORMAT', error instanceof Error ? error.message : String(error))
    }
    const dappHash = hashTypedData(typedData as Parameters<typeof hashTypedData>[0])
    if (dappHash.toLowerCase() !== bytesToHex(review.appHash)) {
      throw new QuantumDeviceError('UNSUPPORTED_TYPED_DATA', 'The permit has fields the device cannot show (its hash does not match).')
    }
    if (review.wallet.toLowerCase() !== record.wallet.toLowerCase()) {
      throw new QuantumDeviceError('WRONG_DEVICE', 'The connected device does not own this wallet.')
    }
    const screens = typedScreens(review)
    setPrompt({ kind: 'typed', stage: 'review', screens })
    const { signature } = await serial.signTyped(packTypedRequest(request), {
      wallet: review.wallet, digest: bytesToHex(review.digest),
    })
    setPrompt({ kind: 'typed', stage: 'verifying', screens })
    if (!verifyOnchainSignature(device.publicKey, review.digest, signature)) {
      throw new QuantumDeviceError('VERIFY_FAILED', 'The device returned a signature that does not verify. Nothing was sent.')
    }
    return bytesToHex(encodeTypedDataSignature(signature, review.appSeparator, review.contentsHash, review.contentsType)) as Hex
  } catch (error) {
    throw asDeviceError(error)
  } finally {
    setPrompt(null)
  }
}
