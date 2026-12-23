'use client'
import { useState, useEffect } from 'react'
import { createPublicClient } from 'viem'
import { useWalletAddress } from './useWalletAddress'
import { useNetwork } from './NetworkContext'
import { WALLET_TYPE_ABI } from './abis'
import { rpcTransport } from './rpc'

export interface WalletTypeState {
  walletType: 0 | 1 | 2 | null  // 0 = STANDARD, 1 = AGENT, 2 = BVCC QUANTUM WALLET, null = unknown/loading
  isLoading: boolean
}

export function useWalletType(): WalletTypeState {
  const { address, isLoaded } = useWalletAddress()
  const { network } = useNetwork()
  const [walletType, setWalletType] = useState<0 | 1 | 2 | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    if (!isLoaded || !address) {
      setWalletType(null)
      setIsLoading(false)
      return
    }

    setIsLoading(true)

    const client = createPublicClient({
      chain: network.viemChain,
      transport: rpcTransport(network),
    })

    client.readContract({
      address: address as `0x${string}`,
      abi: WALLET_TYPE_ABI,
      functionName: 'walletType',
    })
      .then((result) => {
        setWalletType(result === 1 ? 1 : result === 2 ? 2 : 0)
      })
      .catch(() => {
        setWalletType(null)
      })
      .finally(() => {
        setIsLoading(false)
      })
  }, [address, isLoaded, network.chainId])

  return { walletType, isLoading }
}
