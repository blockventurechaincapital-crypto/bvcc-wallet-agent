// Checks that lib/quantum/*.js are unmodified copies of the BVCC Quantum Wallet web
// console modules (BVCC_Quantum_Wallet_Web/public, console 0.8.0). Those modules are
// tested there against the firmware's vectors and the Foundry contracts; a change made
// only here would sign or display something the tests never saw.
//
//   node scripts/check-quantum-modules.mjs                  hashes against lib/quantum/SHA256SUMS
//   node scripts/check-quantum-modules.mjs --source <dir>   also byte-compares with the console
//
// To update: copy the console files, regenerate SHA256SUMS (sha256sum *.js > SHA256SUMS)
// and run this script with --source.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const DIR = path.join(process.cwd(), 'lib', 'quantum')
const fail = (msg) => { console.error('check-quantum-modules: ' + msg); process.exit(1) }

const sums = fs.readFileSync(path.join(DIR, 'SHA256SUMS'), 'utf8').trim().split('\n').map((line) => {
  const m = /^([0-9a-f]{64}) {2}([a-z]+\.js)$/.exec(line.trim())
  if (!m) fail('malformed SHA256SUMS line: ' + line)
  return { hash: m[1], file: m[2] }
})
const listed = new Set(sums.map((s) => s.file))
for (const f of fs.readdirSync(DIR)) {
  if (f.endsWith('.js') && !listed.has(f)) fail(`lib/quantum/${f} is not listed in SHA256SUMS`)
}
for (const { hash, file } of sums) {
  const bytes = fs.readFileSync(path.join(DIR, file))
  if (createHash('sha256').update(bytes).digest('hex') !== hash) fail(`lib/quantum/${file} differs from SHA256SUMS`)
}

const i = process.argv.indexOf('--source')
if (i > 0) {
  const source = process.argv[i + 1]
  if (!source) fail('--source needs a directory')
  for (const { file } of sums) {
    if (!fs.readFileSync(path.join(source, file)).equals(fs.readFileSync(path.join(DIR, file)))) {
      fail(`lib/quantum/${file} differs from ${path.join(source, file)}`)
    }
  }
}
console.log(`check-quantum-modules: ${sums.length} files OK${i > 0 ? ' (identical to the console)' : ''}`)
