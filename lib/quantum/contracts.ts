import { encodeAbiParameters, hexToBytes, keccak256, type Address, type Hex, type PublicClient } from 'viem'
import type { NetworkConfig, QuantumContracts } from '../networks'

/**
 * Contracts of the BVCC Quantum Wallet (BVCC_Quantum_Wallet_Account): the SKALE ML-DSA key
 * factory, the ERC-7913 verifier, the wallet factory and the account itself.
 */

/** ParamSet id of ML-DSA-65 in the SKALE contracts (IMLDSAVerifier.sol: ML_DSA_65 = 1). */
export const ML_DSA_65 = 1

export const PUBLIC_KEY_BYTES = 1952

/** MLDSAKeyFactory.AStatus */
const A_STORED = 2

export const QUANTUM_KEY_FACTORY_ABI = [
  { type: 'function', name: 'registerA', stateMutability: 'nonpayable',
    inputs: [{ name: 'set', type: 'uint8' }, { name: 'publicKey', type: 'bytes' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'registerT', stateMutability: 'nonpayable',
    inputs: [{ name: 'set', type: 'uint8' }, { name: 'publicKey', type: 'bytes' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'aStatus', stateMutability: 'view',
    inputs: [{ name: 'set', type: 'uint8' }, { name: 'pkHash', type: 'bytes32' }], outputs: [{ type: 'uint8' }] },
  { type: 'function', name: 'addressesOf', stateMutability: 'view',
    inputs: [{ name: 'set', type: 'uint8' }, { name: 'pkHash', type: 'bytes32' }],
    outputs: [{ name: 'aData', type: 'address' }, { name: 'tData', type: 'address' }] },
  { type: 'function', name: 'isRegistered', stateMutability: 'view',
    inputs: [{ name: 'set', type: 'uint8' }, { name: 'pkHash', type: 'bytes32' }], outputs: [{ type: 'bool' }] },
] as const

export const QUANTUM_WALLET_FACTORY_ABI = [
  { type: 'function', name: 'getWalletAddress', stateMutability: 'view',
    inputs: [{ name: 'publicKeyHash', type: 'bytes32' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'createWallet', stateMutability: 'nonpayable',
    inputs: [{ name: 'publicKey', type: 'bytes' }, { name: 'bindingSignature', type: 'bytes' }],
    outputs: [{ name: 'wallet', type: 'address' }] },
  { type: 'function', name: 'implementation', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'signerVerifier', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'killed', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'error', name: 'FactoryKilledError', inputs: [] },
  { type: 'error', name: 'InvalidPublicKey', inputs: [] },
  { type: 'error', name: 'KeyNotPrecomputed', inputs: [{ name: 'publicKeyHash', type: 'bytes32' }] },
  { type: 'error', name: 'InvalidBindingSignature', inputs: [] },
] as const

export const QUANTUM_ACCOUNT_ABI = [
  { type: 'function', name: 'walletType', stateMutability: 'pure', inputs: [], outputs: [{ type: 'uint8' }] },
  { type: 'function', name: 'publicKeyHash', stateMutability: 'view', inputs: [], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'publicKeySha256', stateMutability: 'view', inputs: [], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'SIGNER_VERIFIER', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
] as const

/** walletType() of a BVCC Quantum Wallet account (0 and 1 are the V5 passkey wallets). */
export const QUANTUM_WALLET_TYPE = 2

/**
 * Runtime code of an ERC-1167 clone of `implementation` (OpenZeppelin Clones): what a wallet
 * made by the quantum factory must hold, byte for byte.
 */
export function cloneRuntimeCode(implementation: Address): Hex {
  return `0x363d3d373d3d3d363d73${implementation.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3`
}

export type PackedUserOpFields = {
  sender: Address; nonce: bigint; initCode: Hex; callData: Hex; accountGasLimits: Hex
  preVerificationGas: bigint; gasFees: Hex; paymasterAndData: Hex; signature: Hex
}

/**
 * Calldata gas of a UserOperation as it travels inside handleOps (EIP-2028: 16 per non-zero
 * byte, 4 per zero byte). The EntryPoint does not meter it: preVerificationGas pays for it.
 */
export function userOpCalldataGas(op: PackedUserOpFields): bigint {
  const encoded = hexToBytes(encodeAbiParameters([{
    type: 'tuple',
    components: [
      { name: 'sender', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'initCode', type: 'bytes' },
      { name: 'callData', type: 'bytes' }, { name: 'accountGasLimits', type: 'bytes32' },
      { name: 'preVerificationGas', type: 'uint256' }, { name: 'gasFees', type: 'bytes32' },
      { name: 'paymasterAndData', type: 'bytes' }, { name: 'signature', type: 'bytes' },
    ],
  }], [op]))
  let gas = 0n
  for (const b of encoded) gas += b === 0 ? 4n : 16n
  return gas
}

/**
 * The least preVerificationGas the bundler takes for a quantum wallet's UserOperation: the
 * transaction's 21,000, the operation's calldata and 10,000 of per-operation EntryPoint work.
 * A 3,424-byte ML-DSA-65 signature alone is about 52,000 of calldata on Ethereum, so the
 * floor shared with passkey wallets (40,000) would let the bundler pay more than it is paid.
 */
export function quantumPreVerificationFloor(op: PackedUserOpFields): bigint {
  return 21_000n + userOpCalldataGas(op) + 10_000n
}

export function quantumKeyHash(publicKey: Uint8Array): Hex {
  if (publicKey.length !== PUBLIC_KEY_BYTES) throw new Error('ML-DSA-65 public key expected')
  return keccak256(publicKey)
}

export type QuantumDeployment = {
  /** Every contract has code and the factory and logic are wired as configured. */
  ready: boolean
  /** Which contract is missing, when not ready. */
  missing: (keyof QuantumContracts)[]
  /** The factory was switched off (FactoryKilled): existing wallets work, new ones cannot be made. */
  killed: boolean
}

/** Whether the configured quantum contracts are deployed on this chain. */
export async function readQuantumDeployment(client: PublicClient, q: QuantumContracts): Promise<QuantumDeployment> {
  const names = ['keyFactory', 'signerVerifier', 'implementation', 'factory'] as const
  const codes = await Promise.all(names.map((n) => client.getCode({ address: q[n] })))
  const missing = names.filter((_, i) => !codes[i] || codes[i] === '0x')
  if (missing.length) return { ready: false, missing: [...missing], killed: false }
  const [impl, killed] = await Promise.all([
    client.readContract({ address: q.factory, abi: QUANTUM_WALLET_FACTORY_ABI, functionName: 'implementation' }),
    client.readContract({ address: q.factory, abi: QUANTUM_WALLET_FACTORY_ABI, functionName: 'killed' }),
  ])
  if (impl.toLowerCase() !== q.implementation.toLowerCase()) return { ready: false, missing: ['factory'], killed }
  return { ready: true, missing: [], killed }
}

export type KeyRegistration = { aStored: boolean; tStored: boolean }

/** How far the key's precomputation (registerA, then registerT) has got. */
export async function readKeyRegistration(client: PublicClient, q: QuantumContracts, keyHash: Hex): Promise<KeyRegistration> {
  const [aStatus, [, tData]] = await Promise.all([
    client.readContract({ address: q.keyFactory, abi: QUANTUM_KEY_FACTORY_ABI, functionName: 'aStatus', args: [ML_DSA_65, keyHash] }),
    client.readContract({ address: q.keyFactory, abi: QUANTUM_KEY_FACTORY_ABI, functionName: 'addressesOf', args: [ML_DSA_65, keyHash] }),
  ])
  const tCode = await client.getCode({ address: tData })
  return { aStored: aStatus === A_STORED, tStored: !!tCode && tCode !== '0x' }
}

/**
 * Whether `wallet` is a BVCC Quantum Wallet of this chain's quantum factory: an exact clone of
 * the configured logic whose key hash maps back to its own address. Null when unknown (RPC).
 */
export async function isQuantumWalletOf(client: PublicClient, q: QuantumContracts, wallet: Address): Promise<boolean | null> {
  try {
    const code = await client.getCode({ address: wallet })
    if (!code || code.toLowerCase() !== cloneRuntimeCode(q.implementation)) return false
    const keyHash = await client.readContract({ address: wallet, abi: QUANTUM_ACCOUNT_ABI, functionName: 'publicKeyHash' })
    const expected = await client.readContract({
      address: q.factory, abi: QUANTUM_WALLET_FACTORY_ABI, functionName: 'getWalletAddress', args: [keyHash],
    })
    return expected.toLowerCase() === wallet.toLowerCase()
  } catch {
    return null
  }
}

/** The quantum generation of `network` whose logic is `implementation` and factory `factory`, or null. */
export function quantumGeneration(network: NetworkConfig, implementation: string, factory?: string): QuantumContracts | null {
  return network.quantumGenerations.find((g) => g.implementation.toLowerCase() === implementation.toLowerCase()
    && (factory === undefined || g.factory.toLowerCase() === factory.toLowerCase())) ?? null
}
