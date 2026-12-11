// Lists the ToUnicode CMaps of a PDF: how many glyphs map to text, and which map to nothing / U+0000 / several
// code points. Explains copy/paste results. Usage: node inspect-tounicode.mjs file.pdf
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

const buf = readFileSync(process.argv[2])
const latin = buf.toString('latin1')
const streams = []
const re = /stream\r?\n/g
let m
while ((m = re.exec(latin))) {
  const start = m.index + m[0].length
  const end = latin.indexOf('endstream', start)
  const dict = latin.slice(Math.max(0, latin.lastIndexOf('obj', m.index)), m.index)
  let data = buf.subarray(start, end)
  if (/FlateDecode/.test(dict)) {
    try { data = inflateSync(data) } catch { continue }
  }
  const text = data.toString('latin1')
  if (text.includes('begincmap') && text.includes('bfchar') || text.includes('bfrange')) streams.push(text)
}

const hex = h => (h.match(/.{4}/g) ?? []).map(x => parseInt(x, 16))
for (const [i, cmap] of streams.entries()) {
  const map = new Map()
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const e of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) map.set(parseInt(e[1], 16), hex(e[2]))
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const e of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const [a, b, c] = [parseInt(e[1], 16), parseInt(e[2], 16), parseInt(e[3], 16)]
      for (let g = a; g <= b; g++) map.set(g, [c + g - a])
    }
  }
  const entries = [...map.entries()]
  const zero = entries.filter(([, u]) => u.length === 0 || u.every(x => x === 0))
  const multi = entries.filter(([, u]) => u.length > 1)
  const show = u => u.map(x => String.fromCodePoint(x) + `(U+${x.toString(16).toUpperCase().padStart(4, '0')})`).join('')
  const scripts = new Set(entries.flatMap(([, u]) => u).map(x => (x >= 0xe80 && x <= 0xeff ? 'Lao' : x >= 0xe00 && x < 0xe80 ? 'Thai' : 'other')))
  console.log(`CMap ${i}: ${entries.length} glyphs, scripts ${[...scripts].join('/')}, unmapped/zero ${zero.length}, multi-code-point ${multi.length}`)
  for (const [g, u] of zero.slice(0, 12)) console.log(`  glyph ${g} -> ${u.length ? 'U+0000' : '(empty)'}`)
  for (const [g, u] of multi.slice(0, 12)) console.log(`  glyph ${g} -> ${show(u)}`)
}
