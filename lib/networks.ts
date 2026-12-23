import type { Chain } from 'viem'
import { arbitrumSepolia, base, arbitrum, mainnet, bsc, polygon, anvil } from 'viem/chains'

/**
 * BVCC Quantum Wallet 1.0 contracts: ERC-4337 accounts owned by the ML-DSA-65 key of the USB
 * hardware wallet (lib/quantum). The account charges the V5 protocol fee (0.15 %) and answers
 * ERC-1271 / ERC-7739, so dApps can check messages and permits the device signs.
 */
export type QuantumContracts = {
  /** Account version, major x 10 + minor (as the device and lib/quantum/eth.js count it): 10 is v1.0. */
  version: 10
  /** SKALE MLDSAKeyFactory: registerA / registerT store a key's precomputation (permissionless). */
  keyFactory: `0x${string}`
  /** BVCCMLDSA65SignerVerifier (ERC-7913) the account logic verifies with. */
  signerVerifier: `0x${string}`
  /** Account logic (BVCCQuantumAccount) every wallet is a clone of. */
  implementation: `0x${string}`
  /** Its factory. Wallet address = clone(factory, implementation, keccak256(publicKey)). */
  factory: `0x${string}`
}

/** The same CREATE2 addresses on every chain (BVCC_Quantum_Wallet_Account, script/Deploy.s.sol,
 *  the BVCC V5 factory admin as owner). Check that code exists before use: a chain has them only
 *  once they are deployed there. */
const QUANTUM_V1: QuantumContracts = {
  version: 10,
  keyFactory: '0xCaED55D314A5E9B52a6Bf26b11374D31a16feB1D',
  signerVerifier: '0x50C47499b075eaB1998FF7F0cFa1dF51940D1900',
  implementation: '0x8F33388673ac70561F22981E9B981cf890bE6Ceb',
  factory: '0x6c8DC03e110423a7F9e3379c693E8184a076493F',
}

export type NetworkConfig = {
  chainId: number
  name: string        // 'Arbitrum Sepolia'
  shortName: string   // 'Arb Sepolia'
  color: string       // hex color for dot
  logo: string        // chain logo URL
  isTestnet: boolean
  /** RPC de la red, en orden: el primero es el de siempre y los demás son de
   *  reserva, de OTRO operador, y solo se usan cuando el anterior falla (caído,
   *  429, límite). Todos aceptan peticiones desde el navegador (CORS), medido el
   *  2026-09-13. Las lecturas los usan con `rpcTransport` (lib/rpc.ts), y la CSP
   *  (`connect-src` en next.config.ts) sale de esta misma lista. */
  rpcUrls: readonly [string, ...string[]]
  blockExplorer: {
    url: string
    name: string       // 'Arbiscan', 'BaseScan'… shown in links, so it must match the chain
    apiUrl: string     // Etherscan v2 API base
    apiChainId: string // chainid param
  }
  nativeToken: {
    symbol: string
    decimals: number
  }
  contracts: {
    factory: `0x${string}` | null      // null = not deployed yet
    agentFactory: `0x${string}` | null // null = not deployed yet
    /** Wallet generation the factories above create. Each generation signs and is
     *  created differently, so the app branches on it (see lib/walletGeneration.ts). */
    walletVersion: 4 | 5
    entryPoint: `0x${string}`
  }
  /** BVCC Quantum Wallet contracts for new wallets. Null where the hardware wallet cannot sign. */
  quantum: QuantumContracts | null
  /** Every quantum generation the app recognizes and signs for, the current one first. */
  quantumGenerations: QuantumContracts[]
  tokens: {
    usdc: `0x${string}` | null
    usdcDecimals: number   // USDC suele ser 6, pero en BNB Chain (Binance-Peg) es 18
    weth: `0x${string}`
  }
  uniswap: {
    swapRouter: `0x${string}`
    quoterV2: `0x${string}`
    poolFee: number        // fee por defecto/preferido; el swap igualmente prueba todos los tiers
    feeTiers?: number[]     // tiers candidatos para elegir el mejor pool (default: estándar v3)
  } | null
  viemChain: Chain
}

const ENTRYPOINT = '0x433709009B8330FDa32311DF1C2AFA402eD8D009' as `0x${string}`

export const NETWORKS: NetworkConfig[] = [
  // ── Testnets ────────────────────────────────────────────────────────────
  {
    chainId: 421614,
    name: 'Arbitrum Sepolia',
    shortName: 'Arb Sepolia',
    color: '#7B61FF',
    logo: 'https://icons.llamao.fi/icons/chains/rsz_arbitrum.jpg',
    isTestnet: true,
    rpcUrls: ['https://sepolia-rollup.arbitrum.io/rpc', 'https://arbitrum-sepolia-rpc.publicnode.com'],
    blockExplorer: {
      url: 'https://sepolia.arbiscan.io',
      name: 'Arbiscan',
      apiUrl: 'https://api.etherscan.io/v2/api',
      apiChainId: '421614',
    },
    nativeToken: { symbol: 'ETH', decimals: 18 },
    contracts: {
      factory: '0x2672951DC1E3f865BA6Fc98e5509dc4B23B260a2',
      agentFactory: '0xE36fb66c21C38536454C1a58fBC5EB1Cb455aD52',
      walletVersion: 5,
      entryPoint: ENTRYPOINT,
    },
    quantum: QUANTUM_V1,
    quantumGenerations: [QUANTUM_V1],
    tokens: {
      usdc: '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d',
      usdcDecimals: 6,
      weth: '0x980B62Da83eFf3D4576C647993b0c1D7faf17c73',
    },
    uniswap: {
      swapRouter: '0x101F443B4d1b059569D643917553c771E1b9663E',
      quoterV2: '0x2779a0CC1c3e0E44D2542EC3e79e3864Ae93Ef0B',
      poolFee: 3000,
    },
    viemChain: arbitrumSepolia,
  },
  // ── Mainnets ────────────────────────────────────────────────────────────
  {
    chainId: 8453,
    name: 'Base',
    shortName: 'Base',
    color: '#0052FF',
    logo: 'https://icons.llamao.fi/icons/chains/rsz_base.jpg',
    isTestnet: false,
    rpcUrls: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
    blockExplorer: {
      url: 'https://basescan.org',
      name: 'BaseScan',
      apiUrl: 'https://api.etherscan.io/v2/api',
      apiChainId: '8453',
    },
    nativeToken: { symbol: 'ETH', decimals: 18 },
    contracts: {
      factory: '0x2672951DC1E3f865BA6Fc98e5509dc4B23B260a2',
      agentFactory: '0xE36fb66c21C38536454C1a58fBC5EB1Cb455aD52',
      walletVersion: 5,
      entryPoint: ENTRYPOINT,
    },
    quantum: QUANTUM_V1,
    quantumGenerations: [QUANTUM_V1],
    tokens: {
      usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      usdcDecimals: 6,
      weth: '0x4200000000000000000000000000000000000006',
    },
    uniswap: {
      swapRouter: '0x2626664c2603336E57B271c5C0b26F421741e481',
      quoterV2: '0x3d4e44Eb1374240CE5F1B136359E4E2Af754cCdB',
      poolFee: 500,
    },
    viemChain: base,
  },
  {
    chainId: 42161,
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    color: '#28A0F0',
    logo: 'https://icons.llamao.fi/icons/chains/rsz_arbitrum.jpg',
    isTestnet: false,
    rpcUrls: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'],
    blockExplorer: {
      url: 'https://arbiscan.io',
      name: 'Arbiscan',
      apiUrl: 'https://api.etherscan.io/v2/api',
      apiChainId: '42161',
    },
    nativeToken: { symbol: 'ETH', decimals: 18 },
    contracts: {
      // V3 factories (CREATE2 → misma address en las 6 redes). Factories V2 viejas: 0x230b…BdEf1 / 0x8D9e…054c.
      factory: '0x2672951DC1E3f865BA6Fc98e5509dc4B23B260a2',
      agentFactory: '0xE36fb66c21C38536454C1a58fBC5EB1Cb455aD52',
      walletVersion: 5,
      entryPoint: ENTRYPOINT,
    },
    quantum: QUANTUM_V1,
    quantumGenerations: [QUANTUM_V1],
    tokens: {
      usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      usdcDecimals: 6,
      weth: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    },
    uniswap: {
      swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
      quoterV2: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
      poolFee: 500,
    },
    viemChain: arbitrum,
  },
  {
    chainId: 1,
    name: 'Ethereum',
    shortName: 'Ethereum',
    color: '#627EEA',
    logo: 'https://icons.llamao.fi/icons/chains/rsz_ethereum.jpg',
    isTestnet: false,
    rpcUrls: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
    blockExplorer: {
      url: 'https://etherscan.io',
      name: 'Etherscan',
      apiUrl: 'https://api.etherscan.io/v2/api',
      apiChainId: '1',
    },
    nativeToken: { symbol: 'ETH', decimals: 18 },
    contracts: {
      factory: '0x2672951DC1E3f865BA6Fc98e5509dc4B23B260a2',
      agentFactory: '0xE36fb66c21C38536454C1a58fBC5EB1Cb455aD52',
      walletVersion: 5,
      entryPoint: ENTRYPOINT,
    },
    quantum: QUANTUM_V1,
    quantumGenerations: [QUANTUM_V1],
    tokens: {
      usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      usdcDecimals: 6,
      weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    },
    uniswap: {
      swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
      quoterV2: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
      poolFee: 500,
    },
    viemChain: mainnet,
  },
  {
    chainId: 56,
    name: 'BNB Chain',
    shortName: 'BNB',
    color: '#F3BA2F',
    logo: 'https://icons.llamao.fi/icons/chains/rsz_bsc.jpg',
    isTestnet: false,
    rpcUrls: ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com'],
    blockExplorer: {
      url: 'https://bscscan.com',
      name: 'BscScan',
      apiUrl: 'https://api.etherscan.io/v2/api',
      apiChainId: '56',
    },
    nativeToken: { symbol: 'BNB', decimals: 18 },
    contracts: {
      factory: '0x2672951DC1E3f865BA6Fc98e5509dc4B23B260a2',
      agentFactory: '0xE36fb66c21C38536454C1a58fBC5EB1Cb455aD52',
      walletVersion: 5,
      entryPoint: ENTRYPOINT,
    },
    quantum: QUANTUM_V1,
    quantumGenerations: [QUANTUM_V1],
    tokens: {
      usdc: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', // Binance-Peg USDC (18 decimales)
      usdcDecimals: 18,
      weth: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', // WBNB (wrapped del nativo BNB)
    },
    // Uniswap v3 en BNB Chain — direcciones oficiales (docs.uniswap.org)
    uniswap: {
      swapRouter: '0xB971eF87ede563556b2ED4b1C0b0019111Dd85d2', // SwapRouter02
      quoterV2: '0x78D78E420Da98ad378D7799bE8f4AF69033EB077',
      poolFee: 500, // tier preferido; el swap prueba todos los tiers y elige el mejor
    },
    viemChain: bsc,
  },
  {
    chainId: 137,
    name: 'Polygon',
    shortName: 'Polygon',
    color: '#8247E5',
    logo: 'https://icons.llamao.fi/icons/chains/rsz_polygon.jpg',
    isTestnet: false,
    rpcUrls: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'],
    blockExplorer: {
      url: 'https://polygonscan.com',
      name: 'PolygonScan',
      apiUrl: 'https://api.etherscan.io/v2/api',
      apiChainId: '137',
    },
    nativeToken: { symbol: 'POL', decimals: 18 },
    contracts: {
      factory: '0x2672951DC1E3f865BA6Fc98e5509dc4B23B260a2',
      agentFactory: '0xE36fb66c21C38536454C1a58fBC5EB1Cb455aD52',
      walletVersion: 5,
      entryPoint: ENTRYPOINT,
    },
    quantum: QUANTUM_V1,
    quantumGenerations: [QUANTUM_V1],
    tokens: {
      usdc: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', // USDC nativo (Circle)
      usdcDecimals: 6,
      weth: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', // WPOL (wrapped del nativo POL)
    },
    // Uniswap v3 en Polygon — direcciones oficiales (docs.uniswap.org)
    uniswap: {
      swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', // SwapRouter02
      quoterV2: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
      poolFee: 500,
    },
    viemChain: polygon,
  },
]

/**
 * Local development only: an Anvil fork of Arbitrum Sepolia on chain 31337, to test the
 * BVCC Quantum Wallet end to end (the device signs for 31337 too). Listed only when the build
 * sets NEXT_PUBLIC_BVCC_DEV_ANVIL=1 — Next inlines that at build time, so a build without it
 * never shows this network nor lets the CSP reach 127.0.0.1. Start the fork with
 *   anvil --fork-url https://sepolia-rollup.arbitrum.io/rpc --chain-id 31337
 * It keeps Arbitrum Sepolia's contracts and tokens, so every address is the same. It has no
 * block explorer: explorer links and the explorer-backed history do not work on it.
 */
if (process.env.NEXT_PUBLIC_BVCC_DEV_ANVIL === '1') {
  const sepolia = NETWORKS[0]
  NETWORKS.push({
    ...sepolia,
    chainId: 31337,
    name: 'Anvil (Arbitrum Sepolia fork)',
    shortName: 'Anvil',
    color: '#F2A93B',
    rpcUrls: ['http://127.0.0.1:8545'],
    blockExplorer: { url: '', name: 'Anvil', apiUrl: '', apiChainId: '31337' },
    viemChain: anvil,
  })
}

export const NETWORKS_BY_CHAIN_ID: Record<number, NetworkConfig> = Object.fromEntries(
  NETWORKS.map(n => [n.chainId, n])
)

export function getNetwork(chainId: number): NetworkConfig {
  const n = NETWORKS_BY_CHAIN_ID[chainId]
  if (!n) throw new Error(`Unknown network chainId: ${chainId}`)
  return n
}

export const DEFAULT_NETWORK = NETWORKS[0] // Arbitrum Sepolia
