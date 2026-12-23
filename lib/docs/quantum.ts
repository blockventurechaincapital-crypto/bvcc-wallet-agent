// BVCC Quantum Wallet: the post-quantum ERC-4337 account owned by an ML-DSA-65 key on a USB
// hardware device. Facts here follow BVCC_Quantum_Wallet_Account (contracts, gas) and firmware
// 1.0 (screens, vault, entropy); button names match the /quantum page and the wallet.
import type { LocalizedDoc } from '@/components/DocsPage'

export const quantum: LocalizedDoc = {
  en: {
    title: 'BVCC Quantum Wallet',
    intro:
      'The BVCC Quantum Wallet is an ERC-4337 smart account whose only owner is an ML-DSA-65 key, the post-quantum signature that NIST standardized in FIPS 204. The key lives on a USB hardware device with its own screen, which you build yourself. The device shows every operation it is asked to sign and signs only after you approve it there, and the account verifies the signature on-chain. This page explains how it works, how to create the wallet, and what the device will and will not sign.',
    blocks: [
      {
        type: 'callout',
        tone: 'warn',
        text: 'Status: experimental, deployed on Ethereum, Arbitrum One, Base, BNB Chain and Polygon, and on the Arbitrum Sepolia testnet: every network the device signs for. The contracts and firmware have had internal and AI-assisted security reviews, not an independent audit.',
      },

      { type: 'h2', text: 'A hardware wallet you build yourself' },
      {
        type: 'p',
        text: 'The BVCC Quantum Wallet is a do-it-yourself hardware wallet. It runs on two inexpensive ESP32 boards with a touch screen: the ESP32-2432S028 (2.8 inches, the first board we wrote the firmware for) and an ESP32-S3 board with a 3.5-inch screen that comes in a case. Both are easy to find, so anyone can build a post-quantum wallet now and experiment with it, as the announcements on quantum computing keep coming.',
      },
      {
        type: 'p',
        text: 'Neither board has a secure element, so they stand up to physical attacks less well than a commercial hardware wallet. The **secure installation** narrows that gap: it turns on the chip\'s secure boot and flash encryption for ever, so the board starts only firmware signed by BVCC and its memory cannot be copied to guess the PIN elsewhere. The on-chain side does not change with the board: the same 24 words give the same key, and so the same wallet, on any of them.',
      },
      {
        type: 'p',
        text: '**What you need:** an ESP32-2432S028 board (2.8-inch touch screen) or an ESP32-S3 3.5-inch board, a USB cable that carries data, a computer with Arduino IDE 2, a six-sided die and paper for the 24 words.',
      },
      {
        type: 'list',
        items: [
          'In Arduino IDE, install the ESP32 core 4.0.0 and the three display and touch libraries.',
          'Download the firmware from the bvcc-quantum-wallet repository and set its folder in build_opt.h.',
          'Upload it with **Erase All Flash Before Sketch Upload: Disabled**, then create the key on the board: 100 dice rolls, 15 seconds of finger movement, the 24 words and an 8-digit PIN.',
        ],
      },
      {
        type: 'p',
        text: 'Every step and setting, with photos: [build guide on GitHub](https://github.com/blockventurechaincapital-crypto/bvcc-quantum-wallet#install-the-firmware).',
      },

      { type: 'h2', text: 'Why post-quantum' },
      {
        type: 'p',
        text: 'Ethereum accounts and passkeys are secured by elliptic-curve signatures (secp256k1 and P-256). A large enough quantum computer running Shor\'s algorithm could derive their private keys from public data. ML-DSA (Module-Lattice-Based Digital Signature Algorithm) rests on lattice problems for which no such quantum attack is known; NIST standardized it in 2024 as FIPS 204. ML-DSA-65 is its middle security level.',
      },
      {
        type: 'p',
        text: 'The BVCC Quantum Wallet has no elliptic-curve owner at all. Its smart account accepts only ML-DSA-65 signatures from the device key and checks them on-chain, through an ERC-7913 verifier built on SKALE\'s mldsa-solidity.',
      },

      { type: 'h2', text: 'The device' },
      {
        type: 'list',
        items: [
          'An ESP32 board with a touch screen (the 2.8-inch ESP32-2432S028 or the 3.5-inch ESP32-S3), connected to the computer by USB. The dashboard talks to it over Web Serial, so use Chrome or Edge on a computer.',
          'Key creation: 100 dice rolls entered on the screen, 15 seconds of touch noise and the chip\'s hardware random generator are combined into the seed of the key.',
          'Backup: 24 BIP39 words. Write them down and keep them offline: they restore the same key, and so the same wallet, on a new device.',
          'PIN: 8 digits. The seed is stored encrypted with AES-256-GCM, under a key derived from the PIN with PBKDF2-HMAC-SHA256 (100,000 rounds). Five wrong PINs erase the device; restore it from the 24 words.',
          'Auto-lock after 5 minutes without use.',
          'Menu: ADDRESS shows the wallet address and its QR code, computed by the device from its own key. SETTINGS → INFO shows the firmware, the key fingerprint, the wallet and the networks. SETTINGS → SECURITY shows the 24 words, erases the device, and turns blind signing on or off: BLIND SIGNING for transactions, BLIND TYPED DATA for EIP-712 data. SETTINGS → CONTACTS lists the contacts saved on the device and deletes them (hold DELETE).',
        ],
      },

      { type: 'h3', text: 'ESP32-2432S028 · 2.8-inch' },
      {
        type: 'gallery',
        items: [
          { src: '/quantum-device/device-splash.webp', alt: 'The device starting up, showing the BVCC Wallet logo', caption: 'Start-up: ML-DSA-65, post-quantum.' },
          { src: '/quantum-device/device-pin.webp', alt: 'The PIN pad of the device', caption: 'Unlock with the 8-digit PIN. Five wrong PINs erase it.' },
          { src: '/quantum-device/device-ready.webp', alt: 'The main menu: ADDRESS, SETTINGS and HOLD LOCK', caption: 'Ready: waiting for a request over USB.' },
        ],
      },
      { type: 'h3', text: 'ESP32-S3 · 3.5-inch' },
      {
        type: 'gallery',
        items: [
          { src: '/quantum-device/s3-photo-splash.webp', alt: 'The ESP32-S3 board in its black case, showing the BVCC Wallet logo', caption: 'Start-up, in its case.' },
          { src: '/quantum-device/s3-photo-pin.webp', alt: 'The PIN pad of the ESP32-S3 board', caption: 'The same PIN pad, drawn at 480 × 320.' },
          { src: '/quantum-device/s3-photo-ready.webp', alt: 'The main menu of the ESP32-S3 board: ADDRESS, SETTINGS and HOLD LOCK', caption: 'Same 24 words: the same key as on the 2.8-inch board.' },
          { src: '/quantum-device/s3-photo-security.webp', alt: 'The SECURITY menu: WORDS, ERASE and BLIND SIGNING: OFF', caption: 'SECURITY: words, erase, and blind signing off.' },
        ],
      },

      { type: 'h2', text: 'Create your wallet' },
      {
        type: 'p',
        text: 'The wallet address comes from the device key alone (a CREATE2 clone), so it is the same on every network where the contracts exist. Creating it takes three transactions, paid by any wallet you connect (MetaMask or WalletConnect), and one approval on the device.',
      },
      {
        type: 'table',
        headers: ['Step', 'What happens', 'Gas'],
        rows: [
          ['1–2', 'registerA and registerT store the precomputed form of the key that the account verifies with. Once per key and network; anyone can pay for it.', '~14 M'],
          ['3', 'The device shows CREATE WALLET: the wallet address, the factory, the account version and the key fingerprint. Hold APPROVE to sign the binding.', '—'],
          ['4', 'createWallet deploys the wallet with the binding the device signed.', '~4 M'],
        ],
      },
      {
        type: 'list',
        items: [
          'Open Access → "BVCC Quantum Wallet (USB)", or go to /quantum. Connect the device and unlock it with its PIN.',
          'Choose the network, connect the wallet that pays the gas, click "Create wallet" and follow the steps.',
          'Fund the new wallet: each operation first reserves its gas from the wallet\'s own balance.',
          'Click "Enter". Next time, connecting the device is enough.',
        ],
      },

      { type: 'h2', text: 'What the device shows and signs' },
      {
        type: 'table',
        headers: ['Request', 'What the device shows'],
        rows: [
          ['Send', 'The recipient and amount of the network\'s coin or of an ERC-20 token, the protocol fee and the total.'],
          ['Approve or revoke', 'The token, the spender (Uniswap routers by name) and the allowance. UNLIMITED is shown in orange.'],
          ['Swap', 'Uniswap, from this wallet or from app.uniswap.org: the most you sell, the least you receive and that it arrives in this wallet. If the app keeps a fee, its percentage.'],
          ['Permit2 allowance', 'What Uniswap asks for before a swap: the token, the contract that may spend it, the limit and until when.'],
          ['Liquidity (Uniswap v4 and v3)', 'New position: the pool, its fee, hooks, the price range and the most each token can cost. Add liquidity: the most each token costs. Remove, collect fees or close: the least each token pays, always to this wallet. The position NFT stays with, or goes to, this wallet. A v3 call on an existing position does not name its tokens: its amounts are shown in raw units.'],
          ['Lending (Aave V3)', 'Supply, withdraw, borrow and repay through the Pool or, for the native coin, Aave\'s gateway: the token and the amount (or all of it), always for this wallet, at the variable rate. Also using a token as collateral or not, E-Mode, and the allowance that lets the gateway borrow the native coin in this wallet\'s name. On Arbitrum One, Aave\'s compact calls name the token by its reserve number, which the device knows.'],
          ['Batch', 'Up to 4 calls and 8,192 bytes of callData, each call on its own screens.'],
          ['Message (personal_sign)', 'The full text, or hex if it is not text. For Sign-In with Ethereum, the website, with a warning if the account or the chain differs.'],
          ['Permit', 'Permit2 PermitSingle and PermitBatch (up to 2 tokens, what Uniswap asks for to create a position) and EIP-2612 Permit: token, spender, amount, expiry and nonce.'],
          ['Other typed data', 'Refused, unless BLIND TYPED DATA is on. Then the device shows the app, its contract and network (it computes the dApp\'s domain from them, so they are the ones signed for), the type and the data hash, marked NOT DECODED.'],
          ['Anything else', 'Refused, unless BLIND SIGNING is on. Then the device shows the contract, function selector, value and data hash, marked NOT DECODED.'],
        ],
      },
      {
        type: 'p',
        text: 'Every operation ends with a summary: the network, the device\'s own wallet, the account version, the maximum network fee, the nonce, the expiry and the hash being signed. Token names and logos come only from a table pinned in the firmware (network and contract address). It names 1,304 tokens: those of CoinGecko\'s 1,000 largest coins, the main wrapped ones and PureFi\'s UFI, as of December 2026; 99 have a logo. A name says which contract it is, not that the token is worth anything. When two contracts in use on a network share a name, part of the address is added: AERO(9401). Text sent by a dApp never decides them.',
      },
      {
        type: 'callout',
        tone: 'warn',
        text: 'Blind signing lets the device sign what it cannot read: BLIND SIGNING for transactions, BLIND TYPED DATA for EIP-712 data such as orders or listings, where a single signature can hand over tokens without any transaction. Leave both off unless a dApp you trust needs them, and check the request in the dashboard first. Since firmware 1.3.3 each one turns itself off after one signature that needed it, when the device locks and when it restarts, so it is never left on by mistake; while one is on, the device shows an orange BLIND tag on every screen and the dashboard warns next to the board.',
      },
      {
        type: 'p',
        text: 'Colours on the device (firmware 1.3.4): in each row the label (up to the colon) is grey and the value white; a contact’s name is light blue; what reaches your wallet (“Recipient: this wallet”, “Position NFT to: this wallet”, “For: this wallet” on an Aave deposit) is green; warnings are orange. The colour comes from the firmware, never from what the dApp writes: the text of a message is always all white.',
      },
      {
        type: 'p',
        text: 'Contacts (firmware 1.3.3): save an address on the device with a name and, from then on, every screen that shows that address shows “Contact: name” under it, and an address that only starts and ends like a contact (the trick of address poisoning) gets an orange “NOT name: only looks like it”. Save them from Address book → Save on device, or all at once with Save all on the device: the device shows the name and the full address, and stores the contact only after you hold SAVE, so the computer cannot add one by itself. Check the address character by character against a source you trust. Up to 32 contacts, with names of up to 20 characters without accents. They are stored encrypted under the device key, and only the device deletes them (SETTINGS → CONTACTS).',
      },
      {
        type: 'p',
        text: 'A swap of 6 USDC for WETH on Arbitrum Sepolia, as the 2.8-inch board showed it: the approval with the USDC logo from the pinned table, the swap, and the summary with the Arbitrum logo, where APPROVE is held. On the swap screen the logos are left out because the long minimum amount would leave them no room beside the text.',
      },
      {
        type: 'gallery',
        items: [
          { src: '/quantum-device/device-approve.webp', alt: 'Screen 1 of 3: approve 6 USDC to Uniswap SwapRouter02, with the USDC logo', caption: '1/3: approve 6 USDC to Uniswap SwapRouter02.' },
          { src: '/quantum-device/device-swap.webp', alt: 'Screen 2 of 3: sell 6 USDC, receive at least 0.000593 WETH, protocol fee 0.15%', caption: '2/3: the swap, with the minimum received and the fee.' },
          { src: '/quantum-device/device-summary.webp', alt: 'Screen 3 of 3: summary with the Arbitrum logo and the HOLD APPROVE button', caption: '3/3: network, account, maximum fee, nonce and expiry.' },
          { src: '/quantum-device/device-signed.webp', alt: 'The SIGNED screen after approval', caption: 'Signed with ML-DSA-65 and sent over USB.' },
        ],
      },

      { type: 'h2', text: 'Firmware updates' },
      {
        type: 'p',
        text: 'From firmware 1.4.0, a board running the ESP-IDF build is updated from the dashboard. The board’s card on the wallet page shows its firmware version and, when a newer signed version is listed, a “New firmware update” notice next to it. Open it to see what the board will show, then send it: about half a minute on the S3, two minutes on the 2.8-inch board.',
      },
      {
        type: 'p',
        text: 'The board checks the file again before it installs anything: that it arrived whole (SHA-256), that it is an image for its chip signed with RSA-3072 by a key its current firmware trusts, that it is the BVCC firmware and a newer version. It then shows UPDATE FIRMWARE with the new and current versions, the size, the file’s SHA-256 (compare it with the dashboard) and the signing key, and installs it only after HOLD INSTALL and your PIN. The vault, the PIN and the contacts are kept.',
      },
      {
        type: 'p',
        text: 'The new version starts on trial and is kept once your PIN opens the vault. If it does not get that far, the board goes back to the previous version by itself and says so on its PIN screen. The board accepts only versions signed by BVCC, and only those of its own installation, reversible or secure. The Arduino IDE build cannot install updates. From firmware 1.4.7, SETTINGS → FIRMWARE on the board also lets you **go back** to the version you had, without a computer: hold GO BACK and enter your PIN.',
      },

      { type: 'h2', text: 'dApps and WalletConnect' },
      {
        type: 'list',
        items: [
          'In the wallet, open WalletConnect, paste the dApp\'s URI and approve the session. Sign-in, permits and transactions go to the device.',
          'Signatures use ERC-1271 with ERC-7739, so dApps verify them with isValidSignature against the wallet address. The dashboard checks every signature that way before it returns it.',
          'Typed data other than the two permits is refused before it reaches the device.',
          'Batches save signatures and gas. Checking a quantum signature costs the network about 3.7 M gas, and Uniswap may ask for three steps (approve the token, sign a permit, swap), with the permit\'s signature checked again inside the swap: 3 signatures and about 12 M gas. With Atomic batch signing (EIP-5792) on in Settings, a dApp that supports it sends the steps as one batch: 1 signature and about 4.4 M gas. Turn it on only for dApps you trust, reconnect the dApp after changing it, and read every call of the batch on the device before you approve.',
        ],
      },

      { type: 'h2', text: 'Networks and contracts' },
      {
        type: 'p',
        text: 'The device signs for Ethereum, Arbitrum One, Base, BNB Chain, Polygon and the Arbitrum Sepolia testnet. The BVCC Quantum Wallet 1.0 contracts are deployed with CREATE2, so they have the same addresses on every network where they exist. They are deployed on all of them.',
      },
      {
        type: 'table',
        headers: ['Contract', 'Address'],
        rows: [
          ['Account logic (BVCCQuantumAccount)', '0x8F33388673ac70561F22981E9B981cf890bE6Ceb'],
          ['Wallet factory (BVCCQuantumWalletFactory)', '0x6c8DC03e110423a7F9e3379c693E8184a076493F'],
          ['ML-DSA-65 verifier (ERC-7913)', '0x50C47499b075eaB1998FF7F0cFa1dF51940D1900'],
          ['Key factory (SKALE MLDSAKeyFactory)', '0xCaED55D314A5E9B52a6Bf26b11374D31a16feB1D'],
          ['EntryPoint v0.9', '0x433709009B8330FDa32311DF1C2AFA402eD8D009'],
        ],
      },

      { type: 'h2', text: 'Gas and fees' },
      {
        type: 'list',
        items: [
          'Verifying ML-DSA-65 on-chain costs about 3.9 million gas per operation, and the signature adds about 3.4 KB of calldata. Layer 2 networks are the cheapest place to use the wallet; on Ethereum each operation costs far more than with a passkey wallet.',
          'Before running an operation, the EntryPoint reserves its maximum gas cost from the wallet\'s balance, so keep some of the network\'s coin in it.',
          'Protocol fee: 0.15%, the same as the agent wallet. It is taken from coin sends, added on top of token transfers, and taken on the tokens a swap or another call brings in.',
          'The BVCC bundler relays the operations, so no other wallet has to pay for them.',
        ],
      },

      { type: 'h2', text: 'Security notes' },
      {
        type: 'list',
        items: [
          'This first board has no secure element: someone with physical access and the right tools could try to extract the key. Keep it as you would a hardware wallet, keep the 24 words offline, and move to a more secure board when one is supported.',
          'The dashboard and your computer are not trusted. Approve only what the device screen shows.',
          'The contracts and firmware have had internal and AI-assisted reviews, and the findings of the last one (December 2026) are fixed. No third party has audited them yet, nor the cryptographic libraries they rely on: the on-chain ML-DSA-65 verifier (SKALE mldsa-solidity), the ML-DSA code on the device (mldsa-native) and in the browser (@noble/post-quantum). If you use it on a mainnet, use small amounts and do so at your own risk.',
        ],
      },
    ],
  },
  es: {
    title: 'BVCC Quantum Wallet',
    intro:
      'La BVCC Quantum Wallet es una smart account ERC-4337 cuyo único dueño es una clave ML-DSA-65, la firma poscuántica que el NIST estandarizó en FIPS 204. La clave vive en un dispositivo hardware USB con pantalla propia, que montas tú mismo. El dispositivo muestra cada operación que se le pide firmar y solo firma cuando la apruebas en él, y la cuenta verifica la firma en la cadena. Esta página explica cómo funciona, cómo crear la cartera y qué firma el dispositivo y qué no.',
    blocks: [
      {
        type: 'callout',
        tone: 'warn',
        text: 'Estado: experimental, desplegada en Ethereum, Arbitrum One, Base, BNB Chain y Polygon, y en la testnet Arbitrum Sepolia: todas las redes para las que firma el dispositivo. Los contratos y el firmware han pasado revisiones de seguridad internas y asistidas por IA, no una auditoría independiente.',
      },

      { type: 'h2', text: 'Una hardware wallet que montas tú mismo' },
      {
        type: 'p',
        text: 'La BVCC Quantum Wallet es una hardware wallet que montas tú mismo. Funciona en dos placas ESP32 baratas con pantalla táctil: la ESP32-2432S028 (2,8 pulgadas, la primera para la que escribimos el firmware) y una placa ESP32-S3 con pantalla de 3,5 pulgadas que viene con carcasa. Las dos son fáciles de conseguir, para que cualquiera pueda montar ya una cartera poscuántica y experimentar con ella, a la vista de los últimos anuncios sobre computación cuántica.',
      },
      {
        type: 'p',
        text: 'Ninguna de las dos placas tiene elemento seguro, así que resisten peor los ataques físicos que una hardware wallet comercial. La **instalación segura** reduce esa diferencia: activa para siempre el arranque seguro y el cifrado de la memoria del chip, así que la placa solo arranca firmware firmado por BVCC y su memoria no se puede copiar para adivinar el PIN en otro sitio. La parte en la cadena no cambia con la placa: las mismas 24 palabras dan la misma clave, y por tanto la misma cartera, en cualquiera de ellas.',
      },
      {
        type: 'p',
        text: '**Qué necesitas:** una placa ESP32-2432S028 (pantalla táctil de 2,8 pulgadas) o una placa ESP32-S3 de 3,5 pulgadas, un cable USB que transmita datos, un ordenador con Arduino IDE 2, un dado de seis caras y papel para las 24 palabras.',
      },
      {
        type: 'list',
        items: [
          'En Arduino IDE, instala el soporte ESP32 4.0.0 y las tres librerías de pantalla y táctil.',
          'Descarga el firmware del repositorio bvcc-quantum-wallet y pon su carpeta en build_opt.h.',
          'Súbelo con **Erase All Flash Before Sketch Upload: Disabled** y crea la clave en la placa: 100 tiradas de dado, 15 segundos moviendo el dedo, las 24 palabras y un PIN de 8 dígitos.',
        ],
      },
      {
        type: 'p',
        text: 'Todos los pasos y ajustes, con fotos: [guía de montaje en GitHub](https://github.com/blockventurechaincapital-crypto/bvcc-quantum-wallet#install-the-firmware).',
      },

      { type: 'h2', text: 'Por qué poscuántica' },
      {
        type: 'p',
        text: 'Las cuentas de Ethereum y las passkeys se protegen con firmas de curva elíptica (secp256k1 y P-256). Un ordenador cuántico suficientemente grande, con el algoritmo de Shor, podría obtener sus claves privadas a partir de datos públicos. ML-DSA (Module-Lattice-Based Digital Signature Algorithm) se apoya en problemas de retículos para los que no se conoce un ataque cuántico así; el NIST la estandarizó en 2024 como FIPS 204. ML-DSA-65 es su nivel de seguridad intermedio.',
      },
      {
        type: 'p',
        text: 'La BVCC Quantum Wallet no tiene ningún dueño de curva elíptica. Su smart account solo acepta firmas ML-DSA-65 de la clave del dispositivo y las comprueba en la cadena, con un verificador ERC-7913 construido sobre mldsa-solidity de SKALE.',
      },

      { type: 'h2', text: 'El dispositivo' },
      {
        type: 'list',
        items: [
          'Una placa ESP32 con pantalla táctil (la ESP32-2432S028 de 2,8 pulgadas o la ESP32-S3 de 3,5 pulgadas), conectada al ordenador por USB. El dashboard habla con ella por Web Serial, así que usa Chrome o Edge en un ordenador.',
          'Creación de la clave: 100 tiradas de dado introducidas en la pantalla, 15 segundos de ruido del táctil y el generador aleatorio por hardware del chip se combinan en la semilla de la clave.',
          'Copia de seguridad: 24 palabras BIP39. Apúntalas y guárdalas fuera de línea: restauran la misma clave, y por tanto la misma cartera, en un dispositivo nuevo.',
          'PIN: 8 dígitos. La semilla se guarda cifrada con AES-256-GCM, con una clave derivada del PIN mediante PBKDF2-HMAC-SHA256 (100.000 rondas). Cinco PIN erróneos borran el dispositivo; se restaura con las 24 palabras.',
          'Bloqueo automático tras 5 minutos sin uso.',
          'Menú: ADDRESS muestra la dirección de la cartera y su código QR, calculados por el dispositivo con su propia clave. SETTINGS → INFO muestra el firmware, la huella de la clave, la cartera y las redes. SETTINGS → SECURITY muestra las 24 palabras, borra el dispositivo y activa o desactiva la firma a ciegas: BLIND SIGNING para transacciones y BLIND TYPED DATA para datos EIP-712. SETTINGS → CONTACTS muestra los contactos guardados en el dispositivo y los borra (mantén DELETE).',
        ],
      },

      { type: 'h3', text: 'ESP32-2432S028 · 2,8 pulgadas' },
      {
        type: 'gallery',
        items: [
          { src: '/quantum-device/device-splash.webp', alt: 'El dispositivo arrancando, con el logo de BVCC Wallet', caption: 'Arranque: ML-DSA-65, poscuántica.' },
          { src: '/quantum-device/device-pin.webp', alt: 'El teclado de PIN del dispositivo', caption: 'Desbloqueo con el PIN de 8 dígitos. Cinco PIN erróneos lo borran.' },
          { src: '/quantum-device/device-ready.webp', alt: 'El menú principal: ADDRESS, SETTINGS y HOLD LOCK', caption: 'Listo: esperando una petición por USB.' },
        ],
      },
      { type: 'h3', text: 'ESP32-S3 · 3,5 pulgadas' },
      {
        type: 'gallery',
        items: [
          { src: '/quantum-device/s3-photo-splash.webp', alt: 'La placa ESP32-S3 en su carcasa negra, con el logo de BVCC Wallet', caption: 'Arranque, con su carcasa.' },
          { src: '/quantum-device/s3-photo-pin.webp', alt: 'El teclado de PIN de la placa ESP32-S3', caption: 'El mismo teclado de PIN, dibujado a 480 × 320.' },
          { src: '/quantum-device/s3-photo-ready.webp', alt: 'El menú principal de la placa ESP32-S3: ADDRESS, SETTINGS y HOLD LOCK', caption: 'Mismas 24 palabras: la misma clave que en la placa de 2,8 pulgadas.' },
          { src: '/quantum-device/s3-photo-security.webp', alt: 'El menú SECURITY: WORDS, ERASE y BLIND SIGNING: OFF', caption: 'SECURITY: palabras, borrado y firma a ciegas apagada.' },
        ],
      },

      { type: 'h2', text: 'Crea tu cartera' },
      {
        type: 'p',
        text: 'La dirección de la cartera sale solo de la clave del dispositivo (un clon CREATE2), así que es la misma en todas las redes donde existan los contratos. Crearla lleva tres transacciones, pagadas por cualquier cartera que conectes (MetaMask o WalletConnect), y una aprobación en el dispositivo.',
      },
      {
        type: 'table',
        headers: ['Paso', 'Qué ocurre', 'Gas'],
        rows: [
          ['1–2', 'registerA y registerT guardan la forma precalculada de la clave con la que verifica la cuenta. Una vez por clave y red; puede pagarlo cualquiera.', '~14 M'],
          ['3', 'El dispositivo muestra CREATE WALLET: la dirección de la cartera, la fábrica, la versión de la cuenta y la huella de la clave. Mantén APPROVE para firmar la vinculación.', '—'],
          ['4', 'createWallet despliega la cartera con la vinculación que firmó el dispositivo.', '~4 M'],
        ],
      },
      {
        type: 'list',
        items: [
          'Abre Acceso → «BVCC Quantum Wallet (USB)», o ve a /quantum. Conecta el dispositivo y desbloquéalo con su PIN.',
          'Elige la red, conecta la cartera que paga el gas, pulsa «Crear cartera» y sigue los pasos.',
          'Añade fondos a la cartera nueva: cada operación reserva antes su gas del saldo de la propia cartera.',
          'Pulsa «Entrar». La próxima vez basta con conectar el dispositivo.',
        ],
      },

      { type: 'h2', text: 'Qué muestra y firma el dispositivo' },
      {
        type: 'table',
        headers: ['Petición', 'Qué muestra el dispositivo'],
        rows: [
          ['Envío', 'El destinatario y el importe de la moneda de la red o de un token ERC-20, la comisión del protocolo y el total.'],
          ['Aprobar o revocar', 'El token, quién gasta (los routers de Uniswap, por su nombre) y el límite. UNLIMITED sale en naranja.'],
          ['Swap', 'Uniswap, desde esta cartera o desde app.uniswap.org: lo máximo que vendes, lo mínimo que recibes y que llega a esta cartera. Si la app se queda una comisión, su porcentaje.'],
          ['Permiso de Permit2', 'Lo que pide Uniswap antes de un swap: el token, el contrato que podrá gastarlo, el límite y hasta cuándo.'],
          ['Liquidez (Uniswap v4 y v3)', 'Nueva posición: el pool, su comisión, los hooks, el rango de precios y lo máximo que puede costar cada token. Añadir liquidez: lo máximo que cuesta cada token. Retirar, cobrar comisiones o cerrar: lo mínimo que paga cada token, siempre a esta cartera. El NFT de la posición se queda en esta cartera o llega a ella. Una llamada v3 sobre una posición existente no nombra sus tokens: sus cantidades salen en unidades brutas.'],
          ['Préstamos (Aave V3)', 'Depositar, retirar, pedir prestado y devolver en el Pool o, para la moneda nativa, en el gateway de Aave: el token y la cantidad (o todo), siempre para esta cartera y a tipo variable. También usar o dejar de usar un token como garantía, el E-Mode y el permiso que deja al gateway pedir prestada la moneda nativa en nombre de esta cartera. En Arbitrum One, las llamadas comprimidas de Aave nombran el token por su número de reserva, que el dispositivo conoce.'],
          ['Lote', 'Hasta 4 llamadas y 8.192 bytes de callData, cada llamada en sus propias pantallas.'],
          ['Mensaje (personal_sign)', 'El texto completo, o en hex si no es texto. En Sign-In with Ethereum, la web, con un aviso si la cuenta o la red no coinciden.'],
          ['Permiso', 'Permit2 PermitSingle y PermitBatch (hasta 2 tokens, lo que pide Uniswap para crear una posición) y EIP-2612 Permit: token, quién gasta, importe, caducidad y nonce.'],
          ['Otros datos estructurados', 'Se rechazan, salvo que BLIND TYPED DATA esté activado. Entonces el dispositivo muestra la app, su contrato y su red (calcula con ellos el dominio de la dApp, así que son aquellos para los que firma), el tipo y el hash de los datos, marcado NOT DECODED.'],
          ['Cualquier otra cosa', 'Se rechaza, salvo que BLIND SIGNING esté activado. Entonces el dispositivo muestra el contrato, el selector de función, el valor y el hash de los datos, marcado NOT DECODED.'],
        ],
      },
      {
        type: 'p',
        text: 'Toda operación termina con un resumen: la red, la cartera del propio dispositivo, la versión de la cuenta, la comisión de red máxima, el nonce, la caducidad y el hash que se firma. Los nombres y logos de los tokens salen solo de una tabla fijada en el firmware (red y dirección del contrato). Conoce 1.304 tokens: los de las 1.000 monedas más grandes de CoinGecko, los principales tokens envueltos y UFI de PureFi, en diciembre de 2026; 99 tienen logo. El nombre dice qué contrato es, no que el token valga algo. Si dos contratos en uso de una red comparten nombre, se añade parte de la dirección: AERO(9401). El texto que manda una dApp nunca los decide.',
      },
      {
        type: 'callout',
        tone: 'warn',
        text: 'La firma a ciegas deja al dispositivo firmar lo que no sabe leer: BLIND SIGNING para transacciones y BLIND TYPED DATA para datos EIP-712 como órdenes o listados, donde una sola firma puede entregar tokens sin ninguna transacción. Déjalas desactivadas salvo que una dApp de confianza las necesite, y revisa antes la petición en el dashboard. Desde el firmware 1.3.3 cada una se apaga sola después de una firma que la necesitó, al bloquearse el dispositivo y al reiniciarse, así que nunca se queda encendida por olvido; mientras una está activada, el dispositivo muestra una marca naranja BLIND en todas las pantallas y el dashboard avisa junto a la placa.',
      },
      {
        type: 'p',
        text: 'Colores en el dispositivo (firmware 1.3.4): en cada fila la etiqueta (hasta los dos puntos) sale en gris y el valor en blanco; el nombre de un contacto, en azul claro; lo que llega a tu cartera («Recipient: this wallet», «Position NFT to: this wallet», «For: this wallet» en un depósito de Aave), en verde; los avisos, en naranja. El color lo pone el firmware, nunca lo que escribe la dApp: el texto de un mensaje sale siempre todo en blanco.',
      },
      {
        type: 'p',
        text: 'Contactos (firmware 1.3.3): guarda una dirección en el dispositivo con un nombre y, desde entonces, toda pantalla que muestre esa dirección mostrará «Contact: nombre» debajo, y una dirección que solo empieza y acaba como un contacto (el truco del envenenamiento de direcciones) muestra en naranja «NOT nombre: only looks like it». Se guardan desde Libreta de contactos → Guardar en la placa, o todos a la vez con Guardar todos en la placa: el dispositivo muestra el nombre y la dirección completa, y guarda el contacto solo si mantienes SAVE, así que el ordenador no puede añadir uno por su cuenta. Comprueba la dirección carácter a carácter con una fuente de confianza. Hasta 32 contactos, con nombres de hasta 20 caracteres sin acentos. Se guardan cifrados con la clave del dispositivo y solo el dispositivo los borra (SETTINGS → CONTACTS).',
      },
      {
        type: 'p',
        text: 'Un swap de 6 USDC a WETH en Arbitrum Sepolia, tal como lo mostró la placa de 2,8 pulgadas: la aprobación con el logo de USDC de la tabla fijada, el swap y el resumen con el logo de Arbitrum, donde se mantiene APPROVE. En la pantalla del swap no salen los logos porque el importe mínimo, largo, no les deja sitio junto al texto.',
      },
      {
        type: 'gallery',
        items: [
          { src: '/quantum-device/device-approve.webp', alt: 'Pantalla 1 de 3: aprobar 6 USDC a Uniswap SwapRouter02, con el logo de USDC', caption: '1/3: aprobar 6 USDC a Uniswap SwapRouter02.' },
          { src: '/quantum-device/device-swap.webp', alt: 'Pantalla 2 de 3: vender 6 USDC, recibir al menos 0,000593 WETH, comisión del 0,15 %', caption: '2/3: el swap, con lo mínimo que recibes y la comisión.' },
          { src: '/quantum-device/device-summary.webp', alt: 'Pantalla 3 de 3: resumen con el logo de Arbitrum y el botón HOLD APPROVE', caption: '3/3: red, cuenta, comisión máxima, nonce y caducidad.' },
          { src: '/quantum-device/device-signed.webp', alt: 'La pantalla SIGNED tras aprobar', caption: 'Firmado con ML-DSA-65 y enviado por USB.' },
        ],
      },

      { type: 'h2', text: 'Actualizar el firmware' },
      {
        type: 'p',
        text: 'Desde el firmware 1.4.0, una placa con la compilación de ESP-IDF se actualiza desde el panel. La tarjeta de la placa, en la página de la cartera, muestra la versión de su firmware y, cuando hay una versión firmada más nueva, un aviso «Nuevo firmware update» a su lado. Ábrelo para ver lo que mostrará la placa y envíalo: tarda medio minuto en la S3 y unos dos minutos en la de 2,8 pulgadas.',
      },
      {
        type: 'p',
        text: 'La placa vuelve a comprobar el archivo antes de instalar nada: que ha llegado entero (SHA-256), que es una imagen para su chip firmada con RSA-3072 por una clave en la que confía su firmware actual, que es el firmware de BVCC y que es una versión más nueva. Después muestra UPDATE FIRMWARE con la versión nueva y la actual, el tamaño, el SHA-256 del archivo (compáralo con el del panel) y la clave que lo firma, y solo lo instala tras HOLD INSTALL y tu PIN. La cartera, el PIN y los contactos se conservan.',
      },
      {
        type: 'p',
        text: 'La versión nueva arranca a prueba y se queda cuando tu PIN abre la cartera. Si no llega hasta ahí, la placa vuelve sola a la versión anterior y lo avisa en la pantalla del PIN. La placa solo acepta versiones firmadas por BVCC, y solo las de su propia instalación, reversible o segura. La compilación del Arduino IDE no instala actualizaciones. Desde el firmware 1.4.7, SETTINGS → FIRMWARE en la placa también permite **volver** a la versión que tenías, sin ordenador: mantén GO BACK y escribe tu PIN.',
      },

      { type: 'h2', text: 'dApps y WalletConnect' },
      {
        type: 'list',
        items: [
          'En la cartera, abre WalletConnect, pega la URI de la dApp y aprueba la sesión. Los inicios de sesión, los permisos y las transacciones van al dispositivo.',
          'Las firmas usan ERC-1271 con ERC-7739, así que las dApps las verifican con isValidSignature contra la dirección de la cartera. El dashboard comprueba así cada firma antes de devolverla.',
          'Los datos tipados que no sean uno de los dos permisos se rechazan antes de llegar al dispositivo.',
          'Los lotes ahorran firmas y gas. Comprobar una firma cuántica le cuesta a la red unos 3,7 M de gas, y Uniswap puede pedir tres pasos (aprobar el token, firmar un permiso y el swap), con la firma del permiso comprobada otra vez dentro del swap: 3 firmas y unos 12 M de gas. Con las Firmas en lote atómicas (EIP-5792) activadas en Ajustes, una dApp que las admita manda los pasos en un solo lote: 1 firma y unos 4,4 M de gas. Actívalas solo con dApps de confianza, vuelve a conectar la dApp después de cambiarlo y lee en el dispositivo cada llamada del lote antes de aprobar.',
        ],
      },

      { type: 'h2', text: 'Redes y contratos' },
      {
        type: 'p',
        text: 'El dispositivo firma para Ethereum, Arbitrum One, Base, BNB Chain, Polygon y la testnet Arbitrum Sepolia. Los contratos de BVCC Quantum Wallet 1.0 se despliegan con CREATE2, así que tienen las mismas direcciones en todas las redes donde existen. Están desplegados en todas ellas.',
      },
      {
        type: 'table',
        headers: ['Contrato', 'Dirección'],
        rows: [
          ['Lógica de la cuenta (BVCCQuantumAccount)', '0x8F33388673ac70561F22981E9B981cf890bE6Ceb'],
          ['Fábrica de carteras (BVCCQuantumWalletFactory)', '0x6c8DC03e110423a7F9e3379c693E8184a076493F'],
          ['Verificador ML-DSA-65 (ERC-7913)', '0x50C47499b075eaB1998FF7F0cFa1dF51940D1900'],
          ['Fábrica de claves (MLDSAKeyFactory de SKALE)', '0xCaED55D314A5E9B52a6Bf26b11374D31a16feB1D'],
          ['EntryPoint v0.9', '0x433709009B8330FDa32311DF1C2AFA402eD8D009'],
        ],
      },

      { type: 'h2', text: 'Gas y comisiones' },
      {
        type: 'list',
        items: [
          'Verificar ML-DSA-65 en la cadena cuesta unos 3,9 millones de gas por operación, y la firma añade unos 3,4 KB de calldata. Las redes de capa 2 son donde más barato sale usar la cartera; en Ethereum cada operación cuesta bastante más que con una cartera de passkey.',
          'Antes de ejecutar una operación, el EntryPoint reserva su coste máximo de gas del saldo de la cartera, así que deja en ella algo de la moneda de la red.',
          'Comisión del protocolo: 0,15 %, la misma que la cartera de agente. Se descuenta de los envíos de la moneda, se suma a las transferencias de tokens y se cobra sobre los tokens que trae un swap u otra llamada.',
          'El bundler de BVCC retransmite las operaciones, así que no hace falta otra cartera que las pague.',
        ],
      },

      { type: 'h2', text: 'Notas de seguridad' },
      {
        type: 'list',
        items: [
          'Esta primera placa no tiene elemento seguro: alguien con acceso físico y las herramientas adecuadas podría intentar extraer la clave. Guárdala como guardarías una hardware wallet, guarda las 24 palabras fuera de línea y pasa a una placa más segura cuando haya una compatible.',
          'El dashboard y tu ordenador no son de fiar. Aprueba solo lo que muestra la pantalla del dispositivo.',
          'Los contratos y el firmware han pasado revisiones internas y asistidas por IA, y los hallazgos de la última (diciembre de 2026) están corregidos. Todavía no los ha auditado ningún tercero, ni a las librerías criptográficas de las que dependen: el verificador ML-DSA-65 en cadena (SKALE mldsa-solidity) y el código ML-DSA del dispositivo (mldsa-native) y del navegador (@noble/post-quantum). Si la usas en mainnet, hazlo con cantidades pequeñas y bajo tu propio riesgo.',
        ],
      },
    ],
  },
}
