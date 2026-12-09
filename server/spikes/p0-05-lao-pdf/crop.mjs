// Renders small, zoomed crops of the key spots (mark placement, line breaks, layout bugs) for docs/design/samples/.
// Usage: node crop.mjs   (after render + verify). Boxes are in PDF points from the top-left of the page.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { OUT } from './quotation.mjs'

const SAMPLES = path.resolve(import.meta.dirname, '../../../docs/design/samples/p0-05')
const SCALE = 3

const crops = [
  // [output name, pdf, page, x, y, w, h]
  ['a-items-marks.png', 'quotation-a-chromium.pdf', 1, 40, 385, 260, 125],
  ['a-terms-wrap.png', 'quotation-a-chromium.pdf', 2, 298, 0, 260, 0],
  ['b2-terms-wrap.png', 'quotation-b2-pdfkit-segmenter.pdf', 2, 298, 0, 260, 0],
  ['b3-items-marks.png', 'quotation-b3-pdfkit-segmenter-ot.pdf', 1, 40, 385, 260, 125],
  ['b3-terms-wrap.png', 'quotation-b3-pdfkit-segmenter-ot.pdf', 2, 298, 0, 260, 0],
  ['b-native-bugs.png', 'quotation-b-pdfkit.pdf', 1, 280, 35, 278, 260],
]

/** Finds the y range of the Terms column on page 2 (its top depends on the totals table height). */
async function termsBox(page) {
  const tc = await page.getTextContent()
  const h = page.view[3]
  const ys = tc.items.filter(it => it.transform[4] > 298 && /ລວມ:|ບໍ່ລວມ:|หมายเหตุ|Terms|หนี้/.test(it.str)).map(it => h - it.transform[5])
  return [Math.min(...ys) - 16, 165]
}

mkdirSync(SAMPLES, { recursive: true })
for (const [name, file, p, x, y0, w, h0] of crops) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path.join(OUT, file))), disableFontFace: true, verbosity: 0 }).promise
  const page = await doc.getPage(p)
  const [y, h] = h0 ? [y0, h0] : await termsBox(page)
  const vp = page.getViewport({ scale: SCALE })
  const full = createCanvas(vp.width, vp.height)
  const ctx = full.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, vp.width, vp.height)
  await page.render({ canvasContext: ctx, viewport: vp, canvas: full }).promise
  const out = createCanvas(Math.round(w * SCALE), Math.round(h * SCALE))
  out.getContext('2d').drawImage(full, x * SCALE, y * SCALE, w * SCALE, h * SCALE, 0, 0, w * SCALE, h * SCALE)
  const png = out.toBuffer('image/png')
  writeFileSync(path.join(SAMPLES, name), png)
  console.log(name, `${out.width}×${out.height}`, `${(png.length / 1024).toFixed(0)} KB`)
}
