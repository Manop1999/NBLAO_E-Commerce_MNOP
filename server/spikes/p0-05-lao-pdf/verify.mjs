// Checks every PDF in out/: renders pages to PNG (pdf.js + @napi-rs/canvas), extracts text the way a viewer's
// copy does (pdf.js getTextContent) and with xpdf `pdftotext`, then compares with the source strings.
// Usage: node verify.mjs [file.pdf …]   (default: out/quotation-*.pdf)
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFiumLibrary } from '@hyzyla/pdfium'
import { OUT, expectedStrings } from './quotation.mjs'

const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(OUT).filter(f => /^quotation-.*\.pdf$/.test(f)).map(f => path.join(OUT, f))

/**
 * Comparison key: NFKC (a copied ຳ may come out as ໍ + າ, which is the same text after NFKC — the search columns of
 * P0-04 use NFKC too), no whitespace and no zero-width characters (copy may add or drop spaces/line breaks).
 */
const key = s => s.normalize('NFKC').replace(/[\s​‌‍⁠﻿]/g, '')
const ZW = /[​‌‍⁠﻿]/g

function pdftotext(file) {
  try {
    // Reading order (no -layout): -layout interleaves side-by-side columns line by line.
    return execFileSync('pdftotext', ['-enc', 'UTF-8', file, '-'], { encoding: 'utf8' })
  } catch (e) {
    return `(pdftotext failed: ${e.message})`
  }
}

// PDFium is the engine of the Chrome/Edge PDF viewer: its text is close to what a user copies there.
const pdfium = await PDFiumLibrary.init()
async function pdfiumText(buf) {
  const d = await pdfium.loadDocument(buf)
  let t = ''
  for (const page of d.pages()) t += page.getText() + '\n'
  d.destroy()
  return t
}

const report = {}
for (const file of files) {
  const data = new Uint8Array(readFileSync(file))
  const bytes = data.length // pdf.js transfers (detaches) the buffer
  const pdfiumTxt = await pdfiumText(new Uint8Array(data))
  const doc = await pdfjs.getDocument({ data, useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise
  let pdfjsText = ''
  const fonts = new Set()
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const tc = await page.getTextContent()
    pdfjsText += tc.items.map(it => it.str + (it.hasEOL ? '\n' : '')).join('') + '\n'
    for (const s of Object.values(tc.styles)) fonts.add(s.fontFamily)
    const viewport = page.getViewport({ scale: 2 })
    const canvas = createCanvas(viewport.width, viewport.height)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, viewport.width, viewport.height)
    await page.render({ canvasContext: ctx, viewport, canvas }).promise
    writeFileSync(file.replace(/\.pdf$/, `-p${p}.png`), canvas.toBuffer('image/png'))
  }
  const xpdfText = pdftotext(file)
  const base = file.replace(/\.pdf$/, '')
  writeFileSync(`${base}.pdfjs.txt`, pdfjsText)
  writeFileSync(`${base}.pdftotext.txt`, xpdfText)
  writeFileSync(`${base}.pdfium.txt`, pdfiumTxt)

  const nul = s => (s.match(/\u0000/g) ?? []).length
  const zw = s => (s.match(ZW) ?? []).length
  const result = {
    pages: doc.numPages,
    bytes,
    nulChars: { pdfjs: nul(pdfjsText), pdftotext: nul(xpdfText), pdfium: nul(pdfiumTxt) },
    zeroWidthChars: { pdfjs: zw(pdfjsText), pdftotext: zw(xpdfText), pdfium: zw(pdfiumTxt) },
  }
  for (const [name, text] of [['pdfjs', pdfjsText], ['pdftotext', xpdfText], ['pdfium', pdfiumTxt]]) {
    const hay = key(text)
    const missing = expectedStrings().filter(s => !hay.includes(key(s)))
    result[name] = { found: `${expectedStrings().length - missing.length}/${expectedStrings().length}`, missing }
  }
  report[path.basename(file)] = result
}
pdfium.destroy()
writeFileSync(path.join(OUT, 'verify.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
