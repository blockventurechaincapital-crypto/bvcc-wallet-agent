import type { Metadata } from 'next'
import { Inter, IBM_Plex_Mono } from 'next/font/google'
import './globals.css'
import { Providers } from './providers'

const inter = Inter({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700', '800'],
  variable: '--font-inter',
})
const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
})

const OG_DESC =
  'Give your AI agent (Hermes, Claude, Cursor, LM Studio) a non-custodial wallet with limits it can\'t cross: period budget, allowed tokens, recipient whitelist and instant pause — enforced on-chain. Connect via MCP in one command. Self-custody with Face ID, no KYC.'

export const metadata: Metadata = {
  metadataBase: new URL('https://bvccwallet.blockventurechaincapital.com'),
  title: 'BVCC Agent Wallet — A non-custodial wallet for your AI agent',
  description:
    'Non-custodial smart wallet for AI agents. Connect Hermes, Claude, Cursor or LM Studio over MCP and let your agent transact within on-chain limits: budget, allowed tokens, recipients, instant pause. Self-custody, Face ID, no KYC. ERC-4337.',
  alternates: { canonical: 'https://bvccwallet.blockventurechaincapital.com' },
  keywords: [
    'AI agent wallet',
    'wallet for AI agents',
    'MCP wallet',
    'MCP crypto wallet',
    'Hermes agent wallet',
    'Claude agent wallet',
    'LM Studio wallet',
    'autonomous agent wallet',
    'non-custodial agent wallet',
    'agentic payments',
    'agent wallet',
    'smart wallet',
    'self-custody wallet',
    'ERC-4337',
    'WebAuthn',
    'Face ID wallet',
    'open source wallet',
    'self-hosted wallet',
    'BVCC',
  ],
  openGraph: {
    type: 'website',
    url: 'https://bvccwallet.blockventurechaincapital.com',
    siteName: 'BVCC Agent Wallet',
    title: 'BVCC Agent Wallet — A non-custodial wallet for your AI agent',
    description: OG_DESC,
    images: [{ url: '/bvcc_wallet.png', width: 1254, height: 1254, alt: 'BVCC Agent Wallet' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BVCC Agent Wallet — A non-custodial wallet for your AI agent',
    description: OG_DESC,
    images: ['/bvcc_wallet.png'],
  },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': 'https://www.blockventurechaincapital.com/#organization',
      name: 'BlockVenture Chain Capital',
      url: 'https://www.blockventurechaincapital.com/',
      logo: 'https://www.blockventurechaincapital.com/assets/images/logo.png',
      email: 'contact@blockventurechaincapital.com',
      description: 'DeFi firm building a suite of Uniswap v4 products: the Dynamic Fee Hook (anti-bot protection for liquidity pools), the BVCC Agent Wallet (a non-custodial wallet for AI agents), and Hook Analytics (a real-time on-chain dashboard).',
      foundingDate: '2024-09',
      slogan: 'DeFi infrastructure for Uniswap v4 — anti-bot hooks, an agent wallet, and on-chain analytics.',
      knowsAbout: [
        'Uniswap v4 hooks',
        'MEV and sniper-bot protection',
        'Dynamic swap fees',
        'ERC-4337 account abstraction',
        'Non-custodial smart wallets for AI agents',
        'On-chain analytics',
      ],
      sameAs: [
        'https://x.com/BLOCVENCHAINCAP',
        'https://github.com/blockventurechaincapital-crypto',
        'https://www.linkedin.com/company/blockventure-chain-capital',
        'https://t.me/BVCC_Hook',
      ],
    },
    {
      '@type': 'WebSite',
      '@id': 'https://bvccwallet.blockventurechaincapital.com/#website',
      name: 'BVCC Agent Wallet',
      url: 'https://bvccwallet.blockventurechaincapital.com/',
      inLanguage: ['en', 'es'],
      publisher: { '@id': 'https://www.blockventurechaincapital.com/#organization' },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': 'https://bvccwallet.blockventurechaincapital.com/#app',
      name: 'BVCC Agent Wallet',
      datePublished: '2026',
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web (ERC-4337 smart account on Ethereum, Arbitrum, Base, BNB Chain, Polygon)',
      url: 'https://bvccwallet.blockventurechaincapital.com/',
      description:
        'Experimental non-custodial smart wallet for WebAuthn account abstraction and permission-limited AI agent execution. Give an AI agent a wallet with on-chain limits it cannot cross: period budget, allowed tokens, recipient whitelist, and instant pause. Connect any MCP client (Hermes, Claude, Cursor, LM Studio).',
      featureList: [
        'Non-custodial self-custody with WebAuthn / passkeys (Face ID, fingerprint, security key)',
        'AI-agent permissions enforced on-chain: period budget, allowed tokens, allowed protocols, recipient whitelist, expiry, instant pause',
        'Wallet V5: the wallet measures what each agent operation takes out and charges it against the agent\'s limits, whatever approvals exist',
        'Public internal security report covering every contract generation, in English and Spanish',
        'MCP integration with Hermes, Claude, Cursor, and LM Studio — 57 tools registered in one command',
        'Agent DeFi actions within those limits: token transfers, Uniswap v3/v4 swaps, Aave v3 lending, Uniswap v3/v4 liquidity positions',
        'ERC-4337 account abstraction and ERC-7821 batch execution',
        'No KYC, no email',
        'Open source and self-hostable',
        'BVCC Quantum Wallet: an ERC-4337 account owned by an ML-DSA-65 (FIPS 204) post-quantum key on a do-it-yourself USB hardware signer',
      ],
      isAccessibleForFree: true,
      publisher: { '@id': 'https://www.blockventurechaincapital.com/#organization' },
    },
    {
      '@type': 'FAQPage',
      '@id': 'https://bvccwallet.blockventurechaincapital.com/#faq',
      inLanguage: 'en',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'What is the BVCC Agent Wallet?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'The BVCC Agent Wallet is an experimental, non-custodial smart wallet (ERC-4337 account abstraction with WebAuthn passkeys) that lets you give an AI agent its own wallet with on-chain limits it cannot cross. You keep self-custody; the agent transacts only within the budget, tokens and recipients you allow.',
          },
        },
        {
          '@type': 'Question',
          name: 'What limits can I set on an AI agent?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'You define the limits and the contract enforces them on-chain: spending caps (per transaction, daily, per period and total, in the native token and per ERC-20), an allowed-tokens list, the protocols it may call, a recipient whitelist, an expiry date of at most one year, and an instant pause, per agent or for all of them. On wallet V5 a limit of 0 or an empty list allows nothing, and the wallet measures every token that leaves, so the agent cannot exceed its budget through old approvals. The agent holds its own keypair — BVCC never sees the agent keys.',
          },
        },
        {
          '@type': 'Question',
          name: 'Which AI agents and MCP clients can connect?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Any MCP (Model Context Protocol) client connects in one command, including Hermes, Claude, Cursor and LM Studio. The server registers 57 tools the agent calls to transact within its limits: transfers, Uniswap v3 and v4 swaps, Aave v3 lending, and Uniswap liquidity positions. Read-only mode and per-feature module filters let you expose fewer.',
          },
        },
        {
          '@type': 'Question',
          name: 'Is it really non-custodial?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. BVCC never receives or stores your private keys, cannot recover wallets, and cannot reverse transactions. You authenticate with WebAuthn passkeys (Face ID, fingerprint or a security key), and Ethereum is the only record of your account.',
          },
        },
        {
          '@type': 'Question',
          name: 'Do I need KYC or an email?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'No. There is no KYC, no email and no sign-up forms. You create a wallet directly with a passkey on your device.',
          },
        },
        {
          '@type': 'Question',
          name: 'Which networks are supported?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'The wallet runs on Ethereum, Arbitrum, Base, BNB Chain and Polygon, using ERC-4337 account abstraction and ERC-7821 batch execution. Arbitrum Sepolia is the active testnet.',
          },
        },
        {
          '@type': 'Question',
          name: 'Has the BVCC Agent Wallet been audited?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Not by an independent third party. The contracts went through an internal security review, published in full in English and Spanish: 31 findings across every generation, from V1 to V5, with their fixes. On V5, the current generation, nothing is open: 27 findings are fixed and 4 are documented trust assumptions. The V5 review rounds were run with AI analysis tools. All 78 V5 contracts are source-verified on the block explorers.',
          },
        },
        {
          '@type': 'Question',
          name: 'Is it open source?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. The BVCC Agent Wallet is open source and self-hostable, with its code on GitHub. Smart contracts may still contain bugs — it is Public Beta, so use it accordingly.',
          },
        },
        {
          '@type': 'Question',
          name: 'What is the BVCC Quantum Wallet?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'An ERC-4337 smart account whose only owner is an ML-DSA-65 (FIPS 204) post-quantum key held by a USB hardware device. The device shows each operation on its own screen and signs only after you approve it there; the account verifies the signature on-chain. Verifying ML-DSA-65 costs about 3.9 million gas per operation, so it is cheapest on Layer 2 networks. You build the device yourself: this first version runs on an inexpensive ESP32 board with no secure element, and later versions will move to more secure boards. It runs on Ethereum, Arbitrum One, Base, BNB Chain and Polygon, and on the Arbitrum Sepolia testnet. It is experimental: neither its code nor some of the libraries it uses have been audited by a third party yet. If you use it on a mainnet, use small amounts and do so at your own risk.',
          },
        },
      ],
    },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        className={`${inter.className} ${inter.variable} ${plexMono.variable}`}
        style={{ backgroundColor: '#06080f', color: '#f0f4f8' }}
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
