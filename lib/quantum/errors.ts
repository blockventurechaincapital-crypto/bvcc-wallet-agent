/**
 * The user-facing text of a BVCC Quantum Wallet error: the translation of its code when there
 * is one (lib/i18n/ns/quantum.ts, `quantum.err.<CODE>`), its own message otherwise.
 *
 * Errors from the connected wallet (viem / EIP-1193) carry the whole request in `message`,
 * calldata included, which for a quantum wallet is kilobytes of hex: only their
 * `shortMessage` is shown, and the usual EIP-1193 codes get a translated text.
 */
export function quantumErrorText(t: (key: string) => string, error: unknown): string {
  const translated = (key: string) => {
    const text = t(key)
    return text !== key ? text : null
  }
  const code = (error as { code?: unknown })?.code
  if (typeof code === 'string' && /^[A-Z_]+$/.test(code)) {
    const text = translated(`quantum.err.${code}`)
    if (text) return text
  }
  // EIP-1193 provider errors, wherever viem nested them.
  let e: unknown = error
  for (let depth = 0; e && depth < 6; depth++) {
    const c = (e as { code?: unknown }).code
    if (c === 4001) return translated('quantum.err.WALLET_REJECTED') ?? 'Rejected in the wallet.'
    if (c === 4100) return translated('quantum.err.WALLET_UNAUTHORIZED') ?? 'The wallet has not authorized this account or network for this site.'
    e = (e as { cause?: unknown }).cause
  }
  const short = (error as { shortMessage?: unknown })?.shortMessage
  if (typeof short === 'string' && short) return short
  const message = error instanceof Error ? error.message : String(error)
  return message.length > 300 ? message.slice(0, 300) + '…' : message
}
