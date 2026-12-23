import { createConfig } from 'wagmi'
import { arbitrumSepolia, base, arbitrum, mainnet, bsc, polygon, anvil } from 'wagmi/chains'
import type { Chain } from 'viem'
import { injected, walletConnect } from 'wagmi/connectors'
import { NETWORKS } from './networks'
import { rpcTransport } from './rpc'

const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || 'demo'

/**
 * El RPC de cada red sale de `lib/networks.ts`, que es de donde sale también la
 * lista `connect-src` de la CSP (`next.config.ts`).
 *
 * ⚠️ Antes esto era `http()` **sin URL**, y viem caía entonces a su RPC por
 * defecto, que NO es el nuestro en tres de las seis redes: `eth.merkle.io` en
 * Ethereum, `56.rpc.thirdweb.com` en BNB y `polygon.drpc.org` en Polygon. Con la
 * CSP en enforce eso significaba que **todas las lecturas de wagmi quedaban
 * bloqueadas en esas tres redes**, y el síntoma no se parecía en nada a la causa:
 * el despliegue de una wallet salía —esa transacción la manda la wallet externa
 * por el conector, no por este transporte— pero el recibo no llegaba nunca, así
 * que el alta no pasaba de ahí y la wallet se quedaba sin guardianes. En Arbitrum
 * y Base coincidían por casualidad, que son justo las redes donde se probaba.
 *
 * Deriva de una sola lista y el problema no puede volver.
 */
function transportOf(chainId: number) {
  const n = NETWORKS.find((x) => x.chainId === chainId)
  if (!n) throw new Error(`lib/config.ts: falta el RPC de la red ${chainId} en lib/networks.ts`)
  // La misma lista, con la misma reserva, que las lecturas de la app (lib/rpc.ts).
  return rpcTransport(n)
}

// The local Anvil fork (lib/networks.ts) only exists in builds made with
// NEXT_PUBLIC_BVCC_DEV_ANVIL=1, so the connected wallet can relay and pay there too.
const CHAINS: readonly [Chain, ...Chain[]] = process.env.NEXT_PUBLIC_BVCC_DEV_ANVIL === '1'
  ? [arbitrumSepolia, base, arbitrum, mainnet, bsc, polygon, anvil]
  : [arbitrumSepolia, base, arbitrum, mainnet, bsc, polygon]

export const config = createConfig({
  chains: CHAINS,
  connectors: [
    injected(),
    // 'silent' evita que el Core interno del connector emita console.error
    // por errores benignos del relay (igual que en lib/wcWallet.ts)
    walletConnect({ projectId, showQrModal: false, logger: 'silent' }),
  ],
  transports: Object.fromEntries(CHAINS.map((c) => [c.id, transportOf(c.id)])),
})
