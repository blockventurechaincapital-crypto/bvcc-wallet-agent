import { decodeAbiParameters, encodeAbiParameters, encodeFunctionData, getAddress, type Address, type Hex } from 'viem'
import { hexToBytes, PINNED_TOKENS, UNIVERSAL_ROUTERS } from './quantum/eth.js'
import { decodeUniversalRouterSwap } from './quantum/router.js'
import { UNISWAP_UNIVERSAL_ROUTERS } from './wcCalls'
import { BVCC_FEE_WALLET } from './fees'

/**
 * The BVCC fee on Uniswap Universal Router swaps the owner makes from a dApp.
 *
 * Before a swap is signed, the panel adds the commands that apply the wallet's fee to what it pays:
 *
 * - An ERC-20: SWEEP(token, wallet, 0) goes first. It sends the wallet what the router holds of that
 *   token when it runs, which is nothing, and with a minimum of 0 it cannot fail. The account then
 *   takes its fee on the balance increase of that token, as it does on every swap.
 * - The native coin (ETH, BNB, POL), when the dApp ends with UNWRAP_WETH to the wallet: the coin is
 *   unwrapped into the router, the router pays the wallet's rate (`feeBips`) to the BVCC fee wallet
 *   (PAY_PORTION, shown on the device as an app fee) and SWEEP sends the rest to the wallet, at
 *   least the dApp's minimum less the fee.
 *
 * The call is sent as the dApp made it when there is nothing to add, when the router is not
 * Uniswap's, when the device's decoder would refuse it or when it has no room for more commands
 * (the device takes 12). The result is decoded again and kept only if it is the same swap with
 * exactly the fee added.
 */

const EXECUTE = '0x3593564c' // execute(bytes commands, bytes[] inputs, uint256 deadline)
const CMD_SWEEP = '04'
const CMD_PAY_PORTION = '06'
const CMD_UNWRAP_WETH = '0c'
const MAX_COMMANDS = 12 // the device's limit (BVCC_Quantum_Signer/src/bvcc_router.c)
const NATIVE = '0x0000000000000000000000000000000000000000'
const MSG_SENDER = '0x0000000000000000000000000000000000000001'
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002'

const EXECUTE_ABI = [{
  type: 'function', name: 'execute', stateMutability: 'payable', outputs: [],
  inputs: [{ name: 'commands', type: 'bytes' }, { name: 'inputs', type: 'bytes[]' }, { name: 'deadline', type: 'uint256' }],
}] as const
const ADDR_ADDR_UINT = [{ type: 'address' }, { type: 'address' }, { type: 'uint256' }] as const
const ADDR_UINT = [{ type: 'address' }, { type: 'uint256' }] as const

const UNISWAP = new Set([...UNISWAP_UNIVERSAL_ROUTERS, ...UNIVERSAL_ROUTERS.values()].map((a) => a.toLowerCase()))

export type RouterCall = { target: Address; value: bigint; callData: Hex }

type Swap = { tokenIn: string; tokenOut: string; amountIn: bigint; amountOutMin: bigint; exactOut: boolean; appFeePpm: bigint }

function decode(call: RouterCall, wallet: Address, chainId: number): Swap | null {
  const weth = PINNED_TOKENS.find((t: { wrapsNative?: boolean; chains: number[] }) => t.wrapsNative && t.chains.includes(chainId))?.address
  if (!weth) return null
  try {
    return decodeUniversalRouterSwap(hexToBytes(call.callData), call.value, {
      self: wallet.toLowerCase(), weth, router: call.target.toLowerCase(),
    }) as Swap
  } catch {
    return null
  }
}

/** Whether `token` is a whole, aligned word of `data` after its selector. */
export function tokenIsWord(data: Hex, token: string): boolean {
  const hex = data.slice(10).toLowerCase()
  const word = '0'.repeat(24) + token.slice(2).toLowerCase()
  for (let at = 0; at + 64 <= hex.length; at += 64) {
    if (hex.slice(at, at + 64) === word) return true
  }
  return false
}

function encode(call: RouterCall, commands: string[], inputs: readonly Hex[], deadline: bigint): RouterCall {
  return {
    ...call,
    callData: encodeFunctionData({ abi: EXECUTE_ABI, functionName: 'execute', args: [`0x${commands.join('')}`, inputs, deadline] }),
  }
}

/**
 * The call with the BVCC fee applied (see above). `feeBips` is the wallet's own rate in basis
 * points (15 = 0.15 %), for the native coin; with 0 nothing is added for it.
 */
export function withSwapFee(call: RouterCall, wallet: Address, chainId: number, feeBips = 0n): RouterCall {
  if (call.callData.slice(0, 10).toLowerCase() !== EXECUTE || !UNISWAP.has(call.target.toLowerCase())) return call
  const swap = decode(call, wallet, chainId)
  if (!swap) return call
  const [commandBytes, inputs, deadline] = decodeAbiParameters(EXECUTE_ABI[0].inputs, `0x${call.callData.slice(10)}`)
  const commands = commandBytes.slice(2).match(/../g) ?? []
  const native = swap.tokenOut.toLowerCase() === NATIVE

  if (!native) {
    if (tokenIsWord(call.callData, swap.tokenOut) || commands.length + 1 > MAX_COMMANDS) return call
    const out = encode(call, [CMD_SWEEP, ...commands],
      [encodeAbiParameters(ADDR_ADDR_UINT, [getAddress(swap.tokenOut), wallet, 0n]), ...inputs], deadline)
    const again = decode(out, wallet, chainId)
    const same = !!again && again.tokenIn === swap.tokenIn && again.tokenOut === swap.tokenOut
      && again.amountIn === swap.amountIn && again.amountOutMin === swap.amountOutMin
      && again.exactOut === swap.exactOut && again.appFeePpm === swap.appFeePpm
    return same && tokenIsWord(out.callData, swap.tokenOut) ? out : call
  }

  if (feeBips <= 0n || feeBips > 100n || commands.length + 2 > MAX_COMMANDS) return call
  // The one UNWRAP_WETH that pays the wallet.
  const self = wallet.toLowerCase()
  const unwraps = commands.flatMap((c, i) => {
    if (c !== CMD_UNWRAP_WETH) return []
    const [to, min] = decodeAbiParameters(ADDR_UINT, inputs[i])
    return to.toLowerCase() === self || to.toLowerCase() === MSG_SENDER ? [{ i, min }] : []
  })
  if (unwraps.length !== 1) return call
  const { i, min } = unwraps[0]
  // PAY_PORTION pays floor(balance * bips / 10000): what is left is at least min less its fee.
  const minAfterFee = min - (min * feeBips + 9_999n) / 10_000n
  const out = encode(call,
    [...commands.slice(0, i), CMD_UNWRAP_WETH, CMD_PAY_PORTION, CMD_SWEEP, ...commands.slice(i + 1)],
    [...inputs.slice(0, i),
      encodeAbiParameters(ADDR_UINT, [ADDRESS_THIS, min]),
      encodeAbiParameters(ADDR_ADDR_UINT, [NATIVE, getAddress(BVCC_FEE_WALLET), feeBips]),
      encodeAbiParameters(ADDR_ADDR_UINT, [NATIVE, wallet, minAfterFee]),
      ...inputs.slice(i + 1)], deadline)
  const again = decode(out, wallet, chainId)
  const same = !!again && again.tokenIn === swap.tokenIn && again.tokenOut === swap.tokenOut
    && again.amountIn === swap.amountIn && again.exactOut === swap.exactOut
    && swap.amountOutMin === min && again.amountOutMin === minAfterFee
    && again.appFeePpm === swap.appFeePpm + feeBips * 100n
  return same ? out : call
}

/**
 * Whether the BVCC fee applies to a call as the panel sends it (`sent`, from withSwapFee on
 * `original`), for the fee line of the review.
 */
export function swapFeeApplies(original: RouterCall, sent: RouterCall, wallet: Address, chainId: number): boolean {
  if (sent.callData.slice(0, 10).toLowerCase() !== EXECUTE || !UNISWAP.has(sent.target.toLowerCase())) return false
  const swap = decode(sent, wallet, chainId)
  if (!swap) return false
  return swap.tokenOut.toLowerCase() === NATIVE ? sent.callData !== original.callData : tokenIsWord(sent.callData, swap.tokenOut)
}
