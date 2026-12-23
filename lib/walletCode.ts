// Which deployed code the bundler (app/api/send-userop) accepts as a BVCC passkey wallet.
//
// walletType() is whatever a contract chooses to return, so it cannot decide alone whether
// the bundler pays a sender's gas: a contract that says "0", passes the simulation and then
// fails once mined would make the bundler pay for every failed handleOps. The code decides:
//
//   V5 (every current network)  an ERC-1167 clone of the logic its factory clones
//                               (BVCCSmartWalletV5 for walletType 0, BVCCAgentWalletV5 for 1).
//   V4 (older wallets, still    one runtime per kind with three per-wallet immutables from
//   served)                     OpenZeppelin EIP712: address(this), the EIP-712 domain
//                               separator (name "BVCCSmartWalletV4", version "1", chain id,
//                               wallet) and the chain id. Everything else is byte-identical in
//                               every V4 wallet of every network.
//
// The V4 figures were measured on 2026-12-09: two wallets of each kind created by the V4
// factories (0xfd10… smart, 0xf3A6… agent) on an Arbitrum One fork differ only in those
// three places, and the factories have the same code on all six networks.
import { encodeAbiParameters, hexToBytes, keccak256, toBytes, type Address, type Hex } from 'viem'

/** Runtime code of an ERC-1167 clone of `logic` (OpenZeppelin Clones). */
function cloneRuntimeCode(logic: Address): Hex {
  return `0x363d3d373d3d3d363d73${logic.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3`
}

type PasskeyWalletType = 0 | 1

const V4_TEMPLATES: Record<PasskeyWalletType, {
  length: number; address: number; separator: number; chainId: number; maskedKeccak: Hex
}> = {
  0: { length: 13651, address: 8080, separator: 8122, chainId: 8305,
    maskedKeccak: '0x47a1ff4ce23215e1415e9791117ae32ded2d17f222867a0c5f0e276dc82a0310' },
  1: { length: 22197, address: 14782, separator: 14824, chainId: 15007,
    maskedKeccak: '0x1d889961e590fa57de234188aeda1dec3ceb3add467869a9c073a72f9fb5926a' },
}
const EIP712_DOMAIN_TYPEHASH = keccak256(toBytes('EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'))
const V4_NAME_HASH = keccak256(toBytes('BVCCSmartWalletV4')) // the agent wallet uses the same name
const V4_VERSION_HASH = keccak256(toBytes('1'))

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** True if `code` is the runtime of a V4 BVCC wallet of `walletType` deployed at `wallet`. */
export function isV4WalletCode(code: Hex, wallet: Address, chainId: number, walletType: PasskeyWalletType): boolean {
  const t = V4_TEMPLATES[walletType]
  const bytes = hexToBytes(code)
  if (bytes.length !== t.length) return false
  const separator = hexToBytes(keccak256(encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }],
    [EIP712_DOMAIN_TYPEHASH, V4_NAME_HASH, V4_VERSION_HASH, BigInt(chainId), wallet],
  )))
  const chainWord = hexToBytes(encodeAbiParameters([{ type: 'uint256' }], [BigInt(chainId)]))
  if (!sameBytes(bytes.subarray(t.address, t.address + 20), hexToBytes(wallet))
    || !sameBytes(bytes.subarray(t.separator, t.separator + 32), separator)
    || !sameBytes(bytes.subarray(t.chainId, t.chainId + 32), chainWord)) return false
  const masked = bytes.slice()
  masked.fill(0, t.address, t.address + 20)
  masked.fill(0, t.separator, t.separator + 32)
  masked.fill(0, t.chainId, t.chainId + 32)
  return keccak256(masked) === t.maskedKeccak
}

/** True if `code` is an ERC-1167 clone of `logic`, the logic a V5 factory clones. */
export function isV5WalletCode(code: Hex, logic: Address): boolean {
  return code.toLowerCase() === cloneRuntimeCode(logic)
}
