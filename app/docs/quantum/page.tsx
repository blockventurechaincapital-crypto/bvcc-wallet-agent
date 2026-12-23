import type { Metadata } from 'next'
import DocsPage from '@/components/DocsPage'
import { quantum } from '@/lib/docs/quantum'

export const metadata: Metadata = {
  title: 'BVCC Quantum Wallet — BVCC Wallet Docs',
  description:
    'A post-quantum ERC-4337 wallet: an ML-DSA-65 (FIPS 204) key on a USB hardware device owns the account, which verifies the signature on-chain. How it works, how to create it, what the device signs, networks, contracts and gas.',
}

export default function Page() {
  return <DocsPage doc={quantum} slug="quantum" />
}
