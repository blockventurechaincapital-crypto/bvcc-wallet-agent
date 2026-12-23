<p align="center">
  <img src="assets/bvcc_w.png" alt="BVCC Wallet" width="200">
</p>

<h1 align="center">BVCC Agent Wallet</h1>

<p align="center">
  Experimental open-source non-custodial smart wallet.<br>
  Face ID / WebAuthn · ERC-4337 · Self-custodial · No KYC<br>
  New: <b>BVCC Quantum Wallet</b>, a post-quantum (ML-DSA-65) USB hardware wallet you build yourself
</p>

<p align="center">
  <a href="https://bvccwallet.blockventurechaincapital.com"><b>bvccwallet.blockventurechaincapital.com</b></a>
</p>

<p align="center">
  <a href="#connect-an-ai-agent"><b>Connect an AI agent</b></a> ·
  <a href="#signing-with-dapps"><b>Signing</b></a> ·
  <a href="#bvcc-quantum-wallet-post-quantum-usb-hardware"><b>Quantum Wallet</b></a> ·
  <a href="#documentation"><b>Documentation</b></a> ·
  <a href="docs/agent-integration.md">Agent Integration</a> ·
  <a href="docs/self-hosting.md">Self-Hosting</a> ·
  <a href="docs/contracts.md">Contracts</a> ·
  <a href="docs/bundler-api.md">Bundler API</a>
</p>

## Screenshots & demo

### Dashboard — balances, assets & recent activity
![Dashboard](assets/1.png)

### AI Agents — on-chain spending limits

[![Demo: an AI agent using the wallet on Aave and Uniswap under on-chain limits](https://img.youtube.com/vi/dWUTaWBk68A/maxresdefault.jpg)](https://www.youtube.com/watch?v=dWUTaWBk68A)

▶️ [Watch the demo](https://www.youtube.com/watch?v=dWUTaWBk68A) — an AI agent moving funds on Aave and Uniswap, with the limits enforced by the contract.

| Create wallet (Face ID) | Guardian recovery (2-of-3) |
|:---:|:---:|
| ![Create wallet](assets/0.png) | ![Guardian recovery](assets/3.png) |

## BVCC Quantum Wallet (post-quantum, USB hardware)

<p align="center">
  <img src="public/quantum-device/board-summary.webp" width="520" alt="The BVCC Quantum Wallet board showing the summary screen of an operation before HOLD APPROVE">
</p>

The third wallet type: an ERC-4337 account whose only owner is an **ML-DSA-65** key (NIST FIPS 204, post-quantum) held by a hardware wallet you build yourself on an inexpensive ESP32 touch-screen board. The board shows every operation on its own screen and signs only after you hold APPROVE; the account checks the ML-DSA-65 signature on-chain, so no elliptic-curve key can move its funds.

- **Use it:** [bvccwallet.blockventurechaincapital.com/quantum](https://bvccwallet.blockventurechaincapital.com/quantum), in Chrome or Edge on a computer (Web Serial). Sends, Uniswap swaps and dApps over WalletConnect (sign-in, Permit2 and EIP-2612 permits).
- **Fee:** 0.15 % per applicable transaction, the same as the Agent Wallet, plus about 4 M gas per operation for the on-chain signature check.
- **Firmware, contracts and build guide:** [github.com/blockventurechaincapital-crypto/bvcc-quantum-wallet](https://github.com/blockventurechaincapital-crypto/bvcc-quantum-wallet) (GPL-3.0). Guide on the web: [/docs/quantum](https://bvccwallet.blockventurechaincapital.com/docs/quantum).
- **Status:** experimental. Version 1.0 is deployed on Ethereum, Arbitrum One, Base, BNB Chain and Polygon, and on the Arbitrum Sepolia testnet. Neither its code nor some of the libraries it uses (the on-chain ML-DSA-65 verifier, the post-quantum code on the device and in the browser) have been audited by a third party yet, and the first board has no secure element. If you use it on a mainnet, use small amounts and do so at your own risk.

How the dashboard integrates it (bundler, gas, code checks): [BVCC Quantum Wallet (type 2)](#bvcc-quantum-wallet-type-2--usb-hardware).

## Connect an AI agent

The wallet ships with an MCP server, so any MCP client — Claude, Cursor, LM Studio,
Hermes — can drive it with one command. No plugin, no adapter to write.

```bash
npx -y @bvcc/agent-mcp@latest
```

That registers **57 tools**: transfers, Uniswap v3/v4 swaps, Aave v3 lending, and
Uniswap liquidity positions. Twelve read, seventeen simulate, twenty-eight write, plus four
operating guides the model can read before it acts. Most writes have a matching dry-run.

Want to look around first without any risk?

```bash
BVCC_MCP_READONLY=true npx -y @bvcc/agent-mcp@latest
```

That drops every write tool and leaves the 29 read/simulate ones. It can check balances,
quote a swap and simulate a transaction, and it cannot move anything. `BVCC_MCP_MODULES`
narrows further by feature group (`core`, `aave`, `lp`).

The important part: **the MCP server grants no authority.** It is a convenience layer over
the same `executeAsAgent` path documented in [Agent Integration](docs/agent-integration.md).
Every budget, allowed token, allowed protocol and recipient is checked by the contract on
each call. If the model asks for something outside the envelope you authorized, the
transaction reverts — no matter what the MCP server, or the model, decided to attempt.

| Package | npm | Source | License |
|---|---|---|---|
| `@bvcc/agent-mcp` | [![npm](https://img.shields.io/npm/v/@bvcc/agent-mcp)](https://www.npmjs.com/package/@bvcc/agent-mcp) | [bvcc-agent-mcp](https://github.com/blockventurechaincapital-crypto/bvcc-agent-mcp) | MIT |
| `@bvcc/agent-sdk` | [![npm](https://img.shields.io/npm/v/@bvcc/agent-sdk)](https://www.npmjs.com/package/@bvcc/agent-sdk) | [bvcc-agent-sdk](https://github.com/blockventurechaincapital-crypto/bvcc-agent-sdk) | MIT |

Use the SDK directly if you are writing your own bot in TypeScript instead of wiring up an
assistant. It is the same catalog and the same on-chain limits; the MCP server bundles it.

Full walkthrough — creating the wallet, authorizing the agent, per-client config, and the
Windows `npx.cmd` gotcha — is in [docs/connect-ai.md](docs/connect-ai.md), or
[illustrated on the web](https://bvccwallet.blockventurechaincapital.com/docs/connect-ai).
The server is listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as
`com.blockventurechaincapital/bvcc-agent-wallet`.

## Signing with dApps

Connect to any dApp over WalletConnect. The part worth knowing is what happens when one
asks you to sign.

Most wallets show you a target address and a blob of hex. Sign-blind is how approval
draining works: the dApp displays something reassuring, the calldata says
`approve(attacker, 2^256-1)`, and you find out later. So the wallet decodes the call
before you see it and describes it in a sentence:

```
🟢  Swap 0.5 WETH → USDC (min 1,847.2 USDC)
🟢  Deposit 100 USDC into Aave
🟡  Borrow 50 USDC on Aave                  Creates debt on Aave
🔴  Approve USDC UNLIMITED to 0x9f2c…       Approval to an UNKNOWN address
```

It understands 32 functions across ERC-20, ERC-721/1155, WETH, Aave v3, ENS, Uniswap v3
and v4 — including `multicall`, which it unwraps and summarizes item by item, and the
Universal Router's `execute`, where it decodes the command bytes into the individual swaps
and wraps. Amounts are resolved to real token symbols and decimals, not raw integers.

Each call gets a risk level. 🟢 safe, 🟡 worth reading, 🔴 requires ticking a box before the
button unlocks. Anything it cannot decode is 🟡 by default, and a recognized-but-safe call
to a contract it does not know is downgraded to 🟡 rather than passed as green.

**Unlimited approvals are editable.** When a dApp asks for an infinite allowance, you can
type the amount you actually want. The wallet re-encodes the calldata before signing, so
what reaches the chain is the number you chose.

The signing flow also implements EIP-5792 (`wallet_sendCalls`, `getCallsStatus`,
`getCapabilities`). Batches are signed **one at a time by default**, Ledger-style, so you
approve each step; atomic batching is opt-in from Settings.

Underneath, typed-data signing uses **ERC-7739**: the app's message is nested inside a
struct carrying the wallet's own EIP-712 domain, so a signature cannot be replayed against
another account. It is what makes Uniswap's Permit2 flow work at all. The Solidity and
TypeScript halves are pinned together by a cross-language test vector — see
[docs/signing.md](docs/signing.md).

Available in English and Spanish, summaries included.

## Repository contents

This monorepo contains both halves of the project so judges can review them together:

- **Frontend** — Next.js app (this repo root: `app/`, `components/`, `lib/`, `public/`).
- **Contracts** — Foundry Solidity smart wallet + AI agent wallet contracts (`contracts/`, V4):
  `BVCCWallet` / `BVCCWalletFactory` (personal) and `BVCCAgentWallet` / `BVCCAgentWalletFactory` (AI-agent, on-chain spending limits + per-selector call policies), plus the security layer — `BVCCValidatorRegistry`, `BVCCUniversalRouterValidator`, `BVCCPositionManagerValidator`, `BVCCHookRegistry`, `IBVCCValidator`.
- **Contracts V5** — the new generation (`contracts-v5/`): `BVCCSmartWalletV5` / `BVCCAgentWalletV5` with the `BVCCAgentLogicV5` library and `BVCCWalletFactoryV5`, the `BVCCValidatorRegistryV5` / `BVCCHookRegistryV5` registries, and one validator per protocol in `src/validators/` (Universal Router, Uniswap v4 and v3 position managers, Aave v3, wrapped native token).
- **Tests** — 312 Foundry tests (unit, fork & fuzz) for V4 in `contracts/test/`. Run with `cd contracts && forge install && forge test` (`forge install` restores the libraries, which are git-ignored like `node_modules`). V5 has 191 more (145 unit and invariant, 46 fork) in `contracts-v5/test/`; see [Contracts V5](#contracts-v5-contracts-v5) for how to run them.
- **BVCC Quantum Wallet** — the dashboard side of the post-quantum USB hardware wallet: `lib/quantum/` (device link, review policy, signing), the `/quantum` page and the bundler's support for its accounts. The firmware and the contracts live in their own repo, [`bvcc-quantum-wallet`](https://github.com/blockventurechaincapital-crypto/bvcc-quantum-wallet).
- **Agent tooling** — the SDK and MCP server live in their own repos, published to npm as
  [`@bvcc/agent-sdk`](https://github.com/blockventurechaincapital-crypto/bvcc-agent-sdk) and
  [`@bvcc/agent-mcp`](https://github.com/blockventurechaincapital-crypto/bvcc-agent-mcp) (MIT).
  See [Connect an AI agent](#connect-an-ai-agent).
- **Status** — Experimental public beta; smart contracts internally tested, **not externally audited**.

## Documentation

Developer docs live in [`docs/`](docs/) and on the web at [bvccwallet.blockventurechaincapital.com/docs](https://bvccwallet.blockventurechaincapital.com/docs):

| Guide | What it covers |
|---|---|
| [Connect an AI](docs/connect-ai.md) | Wire any MCP client to the wallet — install, env vars, read-only mode, module filtering |
| [Agent Integration](docs/agent-integration.md) | How an AI agent calls `executeAsAgent` — encoding, limits, whitelists, errors, Foundry + viem examples |
| [Agent Permissions](https://bvccwallet.blockventurechaincapital.com/docs/agent-permissions) | Capabilities vs raw addresses, the four permission layers, call policies (web only) |
| [Signing with dApps](docs/signing.md) | What the wallet shows before you approve — calldata decoding, risk levels, editable approvals, EIP-5792 batching |
| [Setup & Self-Hosting](docs/self-hosting.md) | Clone, configure `.env.local`, optional bundler, PM2 + nginx deployment |
| [Contract Reference](docs/contracts.md) | Wallets, factories, `AuthorizeParams`, deployed addresses, security notes |
| [Bundler API](docs/bundler-api.md) | `POST /api/send-userop` spec, sender validation, fallback behavior |
| [BVCC Quantum Wallet](https://bvccwallet.blockventurechaincapital.com/docs/quantum) | The post-quantum USB hardware wallet: creating it, what the device signs, dApps, networks, contracts and gas (web) |

## Security Report

Internal security & test report for the BVCC Agent Wallet, covering every generation from V1 to V5. V5 is the current one: five review rounds and a red-team exercise, run by the team with AI analysis tools, found seventeen issues before it was deployed. Thirteen were fixed and four are documented trust assumptions. One more, BVCC-31, was reported after deployment by an external audit firm during scoping: unused native value could stay in a Uniswap v4 contract. Validators V5.1 and V4.1 fix it on every network, so nothing is open in V5. It closes BVCC-03, the one risk V4 left open, by measuring what each agent batch takes out of the wallet. All 78 V5 contracts are source-verified on six networks. The V4 findings stay in the report, because V4 wallets still exist. Full files in [`audits/`](audits).

| Report | PDF | View in browser |
|---|---|---|
| English | [Security Report (PDF)](audits/BVCC-Agent-Wallet-Security-Report.pdf) | [Open HTML](https://htmlpreview.github.io/?https://github.com/blockventurechaincapital-crypto/bvcc-wallet-agent/blob/main/audits/bvcc-security-report.html) |
| Español | [Informe de Seguridad (PDF)](audits/BVCC-Agent-Wallet-Informe-Seguridad.pdf) | [Abrir HTML](https://htmlpreview.github.io/?https://github.com/blockventurechaincapital-crypto/bvcc-wallet-agent/blob/main/audits/bvcc-security-report-es.html) |

> Clicking a PDF opens it in GitHub's built-in viewer. "View in browser" renders the HTML source via htmlpreview.github.io. The report is internal, not an external third-party audit.

## License

Licensed under **GPL-3.0-or-later**. See [LICENSE](LICENSE).

## Important Notice

BVCC Wallet is experimental software provided as-is. BlockVenture Chain Capital is currently a Web3 brand/project. It is not a bank, broker, exchange, custodian, investment firm, or regulated financial institution. BVCC Wallet does not custody, control, manage, or recover user funds. Smart contracts may contain bugs or vulnerabilities. Use the software at your own risk and do not use funds you cannot afford to lose.

## Current Status

Public Beta / Experimental Mainnet Release — Internally tested smart contracts; Not externally audited yet; Use small amounts only; Agent Wallet permissions must be reviewed carefully by the user.

## Non-Custodial

BVCC Wallet does not store private keys, custody assets, or recover wallets. The user remains in control through WebAuthn/passkeys and configured guardians.

---

## Stack

- **Next.js 16.2.7** (App Router, Turbopack)
- **viem + wagmi v3** — on-chain reads, deploy via MetaMask/WC
- **WebAuthn API** — native biometric authentication (P256)
- **ERC-4337** — optional self-hosted bundler (`/api/send-userop`) with connected-wallet fallback, EntryPoint OZ v0.9
- **@walletconnect/web3wallet** — wallet mode (dApps connect to BVCC)

---

## Requirements

```bash
node >= 18
npm install --legacy-peer-deps
```

Copy `.env.example` to `.env.local` and fill in your own values:
```bash
cp .env.example .env.local
```
```
BUNDLER_PRIVATE_KEY=0x...          # OPTIONAL — EOA that calls handleOps (see "Bundler vs fallback")
ARBISCAN_API_KEY=...               # Etherscan API v2 (tx history)
COINGECKO_API_KEY=...              # USD prices (optional)
NEXT_PUBLIC_WC_PROJECT_ID=...      # Reown / WalletConnect project ID
```

> **Quick self-host:** you can leave `BUNDLER_PRIVATE_KEY` empty. The app
> automatically falls back to the connected wallet paying the gas. See below.

---

## Development

```bash
npm run dev        # http://localhost:3000
```

If you hit Turbopack cache errors:
```bash
rm -rf .next && npm run dev
```

---

## Architecture

### Contracts V5 (`contracts-v5/`)

The current generation. Same address on every supported network (Ethereum, Arbitrum One, Base, BNB Chain, Polygon, Arbitrum Sepolia):

| Contract | Address |
|---|---|
| BVCCWalletFactoryV5 (personal) | `0x2672951DC1E3f865BA6Fc98e5509dc4B23B260a2` |
| BVCCWalletFactoryV5 (agent) | `0xE36fb66c21C38536454C1a58fBC5EB1Cb455aD52` |
| BVCCSmartWalletV5 (logic) | `0xc9dE89d54BeB786Bc916131CA6C8c5374507Bd15` |
| BVCCAgentWalletV5 (logic) | `0x360f991B23a3D5202Dc422292697aB07dA279cFA` |
| BVCCAgentLogicV5 (library) | `0x7504bf3c1230eF99eaEFAc03287c8F036CBb6D0E` |
| BVCCValidatorRegistryV5 | `0x7269334AE74DCE4e607eec36268383DD35f28350` |
| BVCCHookRegistryV5 | `0xEaEaC7F6071f7F576Be2aD97898Dd0c0F51BE78A` |

Each protocol call an agent makes is checked by that protocol's validator, active in the registry after a 48-hour delay. Validators are bound to one chain's contract, so their addresses differ per network; the registry reports the active one for each target.

Build and test (the libraries are git-ignored, so install them first, at the versions pinned in `foundry.toml`):

```bash
cd contracts-v5
forge install --no-git foundry-rs/forge-std@v1.16.1 OpenZeppelin/openzeppelin-contracts@v5.6.1
forge test --no-match-path 'test/fork/*'
```

The fork tests in `test/fork/` need an RPC URL for the chain they fork.

### Contracts V4 (`contracts/`)

| Contract | Networks | Address |
|---|---|---|
| BVCCSmartWalletFactoryV4 | Arbitrum One · Base · BNB Chain · Ethereum · Polygon · Arb Sepolia | `0xfd105197109244483b5f870501326E6faec9F93c` |
| BVCCAgentWalletFactoryV4 | Arbitrum One · Base · BNB Chain · Ethereum · Polygon · Arb Sepolia | `0xf3A61F9d64d45362E149A111289546523BCd26a6` |
| BVCCValidatorRegistry | all 6 (same address) | `0x5e371D54AC97a57B0a99145Ed04A3c9fA07850C2` |
| BVCCHookRegistry | all 6 (same address) | `0x551C6e7ABdA04a110790888e711198f25621b066` |
| EntryPoint OZ v0.9 (canonical) | all | `0x433709009B8330FDa32311DF1C2AFA402eD8D009` |

Deterministic CREATE2 deployment — the factories and both registries share the same
address on every network, so each user gets the same wallet address across all supported
chains. The per-router `BVCCUniversalRouterValidator` and per-PositionManager
`BVCCPositionManagerValidator` are chain-specific (each is bound to its chain's router /
position manager); their addresses per network are recorded in
[`contracts/deployments/`](contracts/deployments).

> **V3 (call-policy security model).** V3 hardens the AI-agent path so a stolen agent key
> can no longer redirect funds through a protocol call. Case-3 (DeFi) calls are now
> default-deny per selector: whitelisting a protocol is not enough — the owner must also
> register a call policy that either pins the recipient argument to the wallet, or defers
> to an on-chain validator for calldata where the recipient is buried in dynamic encoding
> (Universal Router, v4 PositionManager). Enabling a complex protocol needs two independent
> steps — BVCC registers its validator in the registry (48h timelock to *allow*, immediate
> to *deny*), and the owner adds the policy — so neither side alone can widen an agent's
> reach. The biometric owner is never restricted by policies; they apply only to agents.
> **V4 (2026-07).** Seven high-severity fixes on top of V3: a cross-function reentrancy through
> the `_currentAgent` flag that let a compromised agent bypass every limit; guardian squatting —
> the factory no longer chooses guardians, so deploying someone else's deterministic address
> gains you nothing; the passkey credential is now announced by the wallet itself in a signed
> call instead of travelling unauthenticated through the factory, and can be rotated after a
> recovery; recovery pauses agents; guardians became replaceable by the owner; and token calls
> may no longer carry native value. Wallets on an older generation see a banner in the app and
> can migrate with the same passkey.
>
> V4 keeps the V2 swap-gas fix (`PROBE_GAS_CAP = 100_000`). Previous V3 factories
> (`0xD42F61AA…` / `0xd866a756…`), V2 factories
> (`0x230b…BdEf1` / `0x8D9e…054c`) and V1 factories (`0xa5290A51…` / `0xc87aa107…`) are
> deprecated. See [`audits/`](audits) for the report, which covers all four rounds.

### Wallet types

**BVCCWallet (type 0 — Personal)**
- Every transaction requires Face ID
- Fee: 0.05% sent automatically to the BVCC fee wallet

**BVCCAgentWallet (type 1 — AI Agent)**
- Extends BVCCWallet
- Lets you delegate operations to AI agents with granular permissions:
  - maxPerTxWei, dailyLimitWei, totalBudgetWei
  - Renewable period budget (e.g. 500 ETH / 7 days)
  - ERC-20 token and DeFi protocol whitelist
  - Per-selector call policies: the recipient of a DeFi call is pinned to the wallet or checked by an on-chain validator
  - Expiry timestamp
- Fee: 0.15% per transaction
- The agent pays its own gas (direct EOA, not AA)

**BVCCQuantumAccount (type 2 — BVCC Quantum Wallet)**
- Owned by the ML-DSA-65 key of a USB hardware wallet; every operation is approved on the device's screen
- Fee: 0.15% per applicable transaction, sent automatically to the BVCC fee wallet
- Created from `/quantum`; details in [BVCC Quantum Wallet (type 2)](#bvcc-quantum-wallet-type-2--usb-hardware)

### Creation flow

1. **Step 1/4 — Network**: pick the deployment network
2. **Step 2/4 — Type**: Personal or AI Agent
3. **Step 3/4 — Guardians**: 3 recovery wallets (2-of-3 required)
4. **Step 4/4 — Deploy**: connect MetaMask, pay gas, receive a deterministic address

### Bundler vs fallback (who pays the gas)

Every operation is a **UserOp signed with WebAuthn (Face ID)**. The only thing
that changes between modes is **who submits it to `EntryPoint.handleOps` and pays
the gas**. The `lib/useSubmitUserOp.ts` hook resolves this automatically:

| Mode | When | Who pays the gas |
|---|---|---|
| **Server-side bundler** | `BUNDLER_PRIVATE_KEY` set (production / VPS) | the server's bundler EOA — Face-ID-only UX, no external wallet |
| **Connected-wallet fallback** | no `BUNDLER_PRIVATE_KEY` (local / self-host) | your connected wallet (MetaMask/WalletConnect), same as when creating the wallet |

Hook flow: it tries `POST /api/send-userop`; if the route responds
`501 { code: 'BUNDLER_NOT_CONFIGURED' }`, it calls `EntryPoint.handleOps([op], yourEOA)`
from the browser with the connected wallet (running `switchChain` if needed and
simulating before signing).

**It does not break non-custodial:** in both modes the UserOp is signed with
WebAuthn P256; whoever pays the gas only **relays** it — they cannot move funds
or change the signer. If there is neither a bundler nor a connected wallet, the
submission fails with a message asking you to connect a gas-funded wallet or set
`BUNDLER_PRIVATE_KEY`.

Bundler security: when running with a key, `/api/send-userop` only accepts
UserOps whose `sender` is a BVCC Wallet/Agent Wallet (`walletType()` ∈ {0,1} if
already deployed, or an `initCode` pointing to one of our factories) — anti
gas-drain. In fallback mode this does not apply because the user pays themselves.

### BVCC Quantum Wallet (type 2 — USB hardware)

An ERC-4337 account (`BVCCQuantumAccount`, BVCC Quantum Wallet 1.0, ERC-1167 clone) whose owner is the
ML-DSA-65 key of the BVCC Quantum Wallet, a USB hardware signer reached over Web
Serial (Chrome or Edge on a computer). The device shows every operation on its
own screen and signs only after a physical approval; its key never leaves it.

- **Where:** Ethereum, Arbitrum One, Base, BNB Chain and Polygon (once `script/Deploy.s.sol`
  has run on the chain; the /quantum page says when it has not), Arbitrum Sepolia, and a
  local Anvil fork of it (below). The device (firmware 1.1) refuses any other chain and any
  account logic and factory it does not pin. The wallet address is the same on every chain.
  Not audited.
- **Entering / creating:** *Access → BVCC Quantum Wallet (USB)* (`/quantum`). The
  wallet address derives from the device key alone. Creating it takes three
  transactions from the connected wallet: `registerA` and `registerT` (the key
  precomputation, ~14M gas, once per key and chain) and `createWallet` with the
  binding the device signs.
- **Operations:** ETH and ERC-20 sends, approvals/revocations and Uniswap swaps
  (USDC ↔ WETH), decoded on the device, up to 4 calls and 8,192 bytes of callData.
  Other calls (dApps) only with **BLIND SIGNING** turned on on the device
  (Settings → Security): the device then shows the contract, function, ETH and
  data hash, and the dashboard its usual risk analysis.
- **dApps / WalletConnect:** `personal_sign` (sign-in)
  and the two permits the device decodes (Permit2 `PermitSingle`, EIP-2612 `Permit`) are
  signed on the device in the ERC-7739 format and checked with `isValidSignature`
  before they are returned; any other typed data and `eth_sign` are refused. Liquidity positions,
  agents and guardians are not offered for this type.
- **Fee:** 0.15 %, the same logic as the agent wallet (`FEE_NUMERATOR = 1500`).
- **Gas:** 3.9M verification gas (ML-DSA-65 on-chain), 165k preVerificationGas.
  The prefund the EntryPoint reserves is about ten times a passkey wallet's.
- **Bundler:** `/api/send-userop` checks every deployed sender's **code**, not only what
  `walletType()` returns (security review 2026-12-09). The check depends on the type:
  - type 0/1 V5: an exact clone of the logic its factory clones;
  - type 0/1 V4: the V4 runtime, with only its per-wallet immutables different (`lib/walletCode.ts`);
  - type 2: an exact clone of the BVCC Quantum Wallet 1.0 logic, at the address its factory
    derives from its key.

  A quantum operation must also carry enough `preVerificationGas` for its own calldata:
  21,000 + calldata + 10,000. The app signs 165,000, which covers the largest operation the
  device signs. its verification gas cap is 4.5M (2M for the others).
- **Code:** `lib/quantum/` holds byte-identical copies of the device's web console
  modules, pinned by `lib/quantum/SHA256SUMS`; `npm run build` refuses to build
  if they changed (`npm run check:quantum`). See `lib/quantum/README.md`.

**Local Anvil fork (development only).** Build or run with
`NEXT_PUBLIC_BVCC_DEV_ANVIL=1` to list an *Anvil (Arbitrum Sepolia fork)* network
on chain 31337 (and to let the CSP reach `127.0.0.1:8545`). Builds without the
variable never show it.

```bash
# an archive RPC: the official one drops the fork block's state after about two hours
anvil --fork-url https://arbitrum-sepolia.gateway.tenderly.co --chain-id 31337
# BVCC_Quantum_Wallet_Account: the 1.0 key factory, verifier, logic and factory (skips what the fork already has)
BVCC_ADMIN=0xa3e06b6443d911915bb4ed157832d43c25d6617d forge script script/Deploy.s.sol:Deploy \
  --rpc-url http://127.0.0.1:8545 --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 --broadcast
NEXT_PUBLIC_BVCC_DEV_ANVIL=1 npm run dev
```

The fork has no block explorer (history and explorer links do not work there).
The public Anvil test accounts carry EIP-7702 delegations on Arbitrum Sepolia, so
on the fork the EntryPoint refuses `handleOps` from them (`Reentrancy()`): use a
fresh key for `BUNDLER_PRIVATE_KEY` or for the wallet that relays.

### On-chain type detection

`useWalletType()` — calls `walletType()` on the contract via viem `readContract`.
It never uses localStorage as the source of truth for the type.
The sidebar shows "Agents" only when `walletType === 1`, and hides liquidity
positions when `walletType === 2` (BVCC Quantum Wallet).

---

## Structure

```
app/
  page.tsx                  # Landing + creation flow (4 steps)
  wallet/
    layout.tsx              # Dynamic sidebar (Agents nav if walletType=1)
    page.tsx                # Dashboard (balance, assets, WalletConnect)
    send/                   # Send ETH/USDC
    swap/                   # Swap ETH↔USDC (Uniswap v3)
    transactions/           # History with filters
    address-book/           # Contacts
    agents/                 # AI agent management (agent wallets only)
    dapps/                  # dApps grid + iframe viewer
    settings/               # Network, guardians, session
    cancel-recovery/        # Cancel a recovery in progress
  recover/                  # Start recovery flow
  api/
    send-userop/            # Optional bundler (handleOps); falls back to connected wallet
    transactions/           # Etherscan API v2 proxy
    prices/                 # CoinGecko USD prices
    check-iframe/           # Detects whether a dApp allows embedding
lib/
  networks.ts               # 6-network config (live: Arbitrum One, Base, BNB Chain, Ethereum, Polygon, Arb Sepolia)
  NetworkContext.tsx        # Active-network React context
  abis.ts                   # ABIs: BVCCWallet, Factory, AgentWallet, AgentFactory
  useWalletType.ts          # Reads walletType() on-chain
  useWalletAddress.ts       # Reads address + credentialId from localStorage
  useSubmitUserOp.ts        # Submits UserOps: server bundler or connected-wallet fallback
  webauthn.ts               # registerWebAuthn / authenticateWebAuthn
  wallet.ts                 # getWalletAddress, getCredentialIdFromChain
  wcWallet.ts               # WalletConnect Web3Wallet singleton
```

---

## localStorage

| Key | Value |
|---|---|
| `bvcc_wallet_credential` | `{credentialId, walletAddress}` |
| `bvcc_active_wallet` | manually entered address |
| `bvcc_guardians` | `[addr1, addr2, addr3]` |
| `bvcc_address_book` | array of contacts |
| `bvcc_active_chain` | chainId of the selected network |
| `bvcc_quantum_wallet` | active BVCC Quantum Wallet: `{wallet, keyHash, fingerprint, factory, implementation}` (public data only) |

---


