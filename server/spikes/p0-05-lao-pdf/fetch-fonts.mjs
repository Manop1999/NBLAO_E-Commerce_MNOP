// Downloads the OFL 1.1 fonts used by the spike from google/fonts at a pinned commit and checks their SHA-256.
// Phetsarath (Lao + Latin; Ministry of Posts and Telecommunications, Laos) and Sarabun (Thai + Latin).
// The fonts are not committed: they go to fonts/ (gitignored) together with their OFL.txt.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const COMMIT = '1179807583d55291a13604e30b6affd988d08bb4'
const FILES = {
  'Phetsarath-Regular.ttf': ['ofl/phetsarath/Phetsarath-Regular.ttf', 'd5d43ecd3d375087e1d81ea2fdd6017a97c155d43cd606d2bd80617689521324'],
  'Phetsarath-Bold.ttf': ['ofl/phetsarath/Phetsarath-Bold.ttf', '4f383edff92b5dd2a298abf7fd8c7543e3c5801487d5b7a5a1c516645f030991'],
  'Phetsarath-OFL.txt': ['ofl/phetsarath/OFL.txt', '6e6efa9b0556d100cfe60690cff5d9be7144df77adabfd2c278dbfee451351ea'],
  'Sarabun-Regular.ttf': ['ofl/sarabun/Sarabun-Regular.ttf', '226d4f368fbc0457990ddef2692679badfd2c1a4e89e5ac4d43c10ba7743b2f1'],
  'Sarabun-Bold.ttf': ['ofl/sarabun/Sarabun-Bold.ttf', 'd38308ca27d067b9a1b79006337c1f9a66c29aa016d96a9d88d3801da7fa83b9'],
  'Sarabun-OFL.txt': ['ofl/sarabun/OFL.txt', 'b26cae1321380296ba8311b632a397d5eac11b47197f9d0aa0b9310f1531ad60'],
}

const dir = path.join(import.meta.dirname, 'fonts')
mkdirSync(dir, { recursive: true })
const sha256 = buf => createHash('sha256').update(buf).digest('hex')

for (const [name, [src, expected]] of Object.entries(FILES)) {
  const target = path.join(dir, name)
  if (existsSync(target) && sha256(readFileSync(target)) === expected) {
    console.log(`ok (cached) ${name}`)
    continue
  }
  const res = await fetch(`https://raw.githubusercontent.com/google/fonts/${COMMIT}/${src}`)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const actual = sha256(buf)
  if (actual !== expected) throw new Error(`${name}: SHA-256 mismatch (${actual})`)
  writeFileSync(target, buf)
  console.log(`ok ${name} (${buf.length} bytes)`)
}
