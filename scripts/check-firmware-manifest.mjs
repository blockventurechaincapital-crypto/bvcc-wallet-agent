// Checks the firmware this app publishes (public/firmware) before a build: every file is listed in
// manifest.json with its size and SHA-256 and nothing else is in the folder; every app is the right build and
// version for its place, and its signature verifies with a BVCC release key (never the test key); the secure
// bootloader carries valid signatures by all three release keys, in order, since the board burns them.
//
//   node scripts/check-firmware-manifest.mjs [folder]
import { createHash, createPublicKey, verify, constants } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { PROGRAMS, SIGNING_KEYS, inspectFirmware } from '../lib/quantum/update.js'

const ROOT = path.resolve(process.argv[2] ?? path.join(process.cwd(), 'public', 'firmware'))
const CHIP = { cyd28: 'ESP32', s335: 'ESP32-S3' }
const RELEASE = SIGNING_KEYS.filter((k) => !k.test).map((k) => k.digest)
const fail = (msg) => { console.error('check-firmware-manifest: ' + msg); process.exit(1) }
const sha256 = (b) => createHash('sha256').update(b).digest('hex')
const listed = new Set(['manifest.json'])

function read(e, what) {
  if (typeof e?.file !== 'string' || !/^[\w./-]+\.bin$/.test(e.file) || e.file.includes('..')) fail(`${what}: bad file name`)
  const file = path.join(ROOT, e.file)
  if (!fs.existsSync(file)) fail(`${what}: ${e.file} is missing`)
  const bytes = fs.readFileSync(file)
  if (bytes.length !== e.size || sha256(bytes) !== e.sha256) fail(`${what}: ${e.file} does not match its size or SHA-256`)
  listed.add(e.file)
  return bytes
}

/** The digests of the keys whose Secure Boot V2 signature (RSA-3072 PSS) verifies over the image. */
function signers(bytes) {
  const image = bytes.subarray(0, bytes.length - 4096), out = []
  for (let i = 0; i < 3; i++) {
    const b = bytes.subarray(image.length + i * 1216, image.length + (i + 1) * 1216)
    if (b[0] !== 0xe7 || b[1] !== 0x02) break
    const n = Buffer.from(b.subarray(36, 420)).reverse(), signature = Buffer.from(b.subarray(812, 1196)).reverse()
    const e = Buffer.alloc(4); e.writeUInt32BE(b.readUInt32LE(420))
    const key = createPublicKey({ key: { kty: 'RSA', n: n.toString('base64url'), e: e.toString('base64url') }, format: 'jwk' })
    if (!verify('sha256', image, { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, signature)) return null
    out.push(sha256(b.subarray(36, 812)))
  }
  return out
}

async function app(bytes, board, build, version, what) {
  const image = await inspectFirmware(new Uint8Array(bytes)).catch((e) => fail(`${what}: ${e.message}`))
  if (image.board !== CHIP[board]) fail(`${what}: built for the ${image.board}`)
  if (image.project !== PROGRAMS[build]) fail(`${what}: it is the program ${image.project}, not ${PROGRAMS[build]}`)
  if (image.version !== version) fail(`${what}: it is version ${image.version}, not ${version}`)
  const keys = signers(bytes)
  if (!keys?.length) fail(`${what}: its signature does not verify`)
  if (!RELEASE.includes(keys[0])) fail(`${what}: not signed with a BVCC release key`)
}

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'))
let apps = 0
for (const [board, builds] of Object.entries(manifest.updates ?? {})) {
  for (const [build, e] of Object.entries(builds)) {
    const what = `updates.${board}.${build}`
    if (!CHIP[board] || !PROGRAMS[build] || !e.from) fail(`${what}: unknown entry`)
    await app(read(e, what), board, build, e.version, what); apps++
  }
}
for (const [board, builds] of Object.entries(manifest.install ?? {})) {
  for (const [build, e] of Object.entries(builds)) {
    const what = `install.${board}.${build}`
    if (!CHIP[board] || !PROGRAMS[build] || !Array.isArray(e.files) || e.files.length !== 4) fail(`${what}: unknown entry`)
    const files = e.files.map((f) => read(f, what))
    await app(files[3], board, build, e.version, what); apps++
    // The 2.8-inch board (ESP32) burns one key digest, the S3 three.
    const wanted = build === 'secure' ? RELEASE.slice(0, board === 's335' ? 3 : 1) : null
    if (wanted && JSON.stringify(signers(files[0])) !== JSON.stringify(wanted)) fail(`${what}: the bootloader is not signed by the release keys the board burns`)
  }
}
for (const f of fs.readdirSync(ROOT, { recursive: true, withFileTypes: true })) {
  const name = path.relative(ROOT, path.join(f.parentPath, f.name)).split(path.sep).join('/')
  if (f.isFile() && !listed.has(name)) fail(`${name} is not in manifest.json: remove it from the published folder`)
}
console.log(`check-firmware-manifest: ${apps} signed apps OK, ${listed.size} files`)
