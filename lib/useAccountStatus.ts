'use client'
import { useQuery } from '@tanstack/react-query'
import { createPublicClient, type Address } from 'viem'
import { readGuardians } from './walletGeneration'
import { BVCC_WALLET_ABI, WALLET_TYPE_ABI } from './abis'
import type { NetworkConfig } from './networks'
import { rpcTransport } from './rpc'
import { quantumWalletFor } from './quantum/wallet'

export type AccountStatus = {
  deployed: boolean
  walletType: 0 | 1 | 2  // 2 = BVCC Quantum Wallet
  nonce: number          // nº de operaciones ejecutadas
  guardianCount: number  // guardians no-cero (de 3)
}

async function fetchStatus(address: string, network: NetworkConfig): Promise<AccountStatus> {
  const client = createPublicClient({ chain: network.viemChain, transport: rpcTransport(network) })
  const addr = address as Address

  const code = await client.getCode({ address: addr })
  const deployed = !!code && code !== '0x'

  if (!deployed) {
    // Not on this network yet: a BVCC Quantum Wallet this browser entered stays one here.
    return { deployed: false, walletType: quantumWalletFor(address) ? 2 : 0, nonce: 0, guardianCount: 0 }
  }

  const [wType, nonce, slots] = await Promise.all([
    client.readContract({ address: addr, abi: WALLET_TYPE_ABI, functionName: 'walletType' }).catch(() => 0),
    client.readContract({ address: addr, abi: BVCC_WALLET_ABI, functionName: 'getNonce', args: [] }).catch(() => 0n),
    readGuardians(client, addr),
  ])

  const ZERO = '0x0000000000000000000000000000000000000000'
  const guardianCount = (slots ?? []).filter(g => g.toLowerCase() !== ZERO).length

  return {
    deployed: true,
    walletType: wType === 1 ? 1 : wType === 2 ? 2 : 0,
    nonce: Number(nonce as bigint),
    guardianCount,
  }
}

export function useAccountStatus(address: string | null, network: NetworkConfig) {
  return useQuery({
    queryKey: ['accountStatus', address, network.chainId],
    queryFn: () => fetchStatus(address!, network),
    enabled: !!address,
    staleTime: 10_000,
    refetchInterval: 20_000,
  })
}
