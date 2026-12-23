# lib/quantum — BVCC Quantum Wallet (USB hardware signer)

The `.js` files here are byte-identical copies of the BVCC Quantum Wallet 1.0 web console
modules (`BVCC_Quantum_Wallet_Web/public`). They are tested there against the firmware
vectors, the device itself and the Foundry contracts (EntryPoint v0.9):

| File | What it does |
|---|---|
| `protocol.js` | `BVCC/1` USB line protocol, request ids, framing |
| `serial.js` | `WalletSerial`: Web Serial session, INFO / PUBKEY / BIND / UOP / MSG / TYPED requests |
| `eth.js` | Digests, CREATE2 clone address, BVCC-UOP-v1 / MSG / TYPED requests, ERC-7739 digests, the device's review policy and screens |
| `router.js` | What a call to Uniswap's Universal Router can take from the wallet and has to give it |
| `positions.js` | What a call to Uniswap's position managers (v4 PositionManager, v3 NonfungiblePositionManager) does to the wallet: deposits, withdrawals, fees, range prices |
| `aave.js` | What a call to Aave V3 (Pool, the native coin's gateway, its debt token) does to the wallet: supply, withdraw, borrow, repay, collateral, E-Mode, borrowing allowance |
| `tokens.js` | The token names the device knows, besides the ones with a logo in `eth.js` |
| `onchain.js` | Previews of the binding and UserOperation screens |
| `verify.js` | ML-DSA-65 verification (`@noble/post-quantum` 0.7.1) |

`SHA256SUMS` pins them. `npm run build` runs `scripts/check-quantum-modules.mjs`, which
fails if any of them changed; `--source <console public dir>` also compares them with the
console. Change them in the console first, test them there, then copy them here.

The TypeScript files are the dashboard's own code:

| File | What it does |
|---|---|
| `contracts.ts` | ABIs and reads of the quantum key factory, verifier, wallet factory and account |
| `device.ts` | One shared USB session with the device (connect, reconnect, identity) |
| `wallet.ts` | The stored quantum wallet, gas limits, and signing UserOperations, messages and permits on the device |

The device signs for Ethereum, Arbitrum One, Base, BNB Chain, Polygon, Arbitrum Sepolia and a
local Anvil fork (31337), and only for the BVCC Quantum Wallet 1.0 account logic and factory it
pins. Not audited.
