// Approach B: pdfkit (JS PDF library; text shaping by fontkit). Two line-breaking variants:
//   B  — pdfkit's own wrapping (UAX #14 via the `linebreak` package; no Lao/Thai dictionary).
//   B2 — our wrapping: Intl.Segmenter word boundaries for Lao/Thai, grapheme clusters as a last resort,
//        each line drawn with lineBreak: false (no characters are inserted into the text).
//   B3 — B2 + OpenType shaping for Phetsarath: fontkit prefers the font's AAT 'morx' table over GSUB/GPOS, and
//        Phetsarath's morx does not swap in the lowered tone-mark glyphs (uni0EC9.blw …) that GSUB does. B3 drops
//        'morx' from the loaded font object so fontkit uses GSUB/GPOS, as HarfBuzz (Chrome) does.
// pdfkit has no font fallback, and the OFL Phetsarath has no Latin letters (only Lao, digits and punctuation):
// every string is split into runs — Lao runs use Phetsarath, everything else (Latin, Thai, digits) uses Sarabun.
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import PDFDocument from 'pdfkit'
import { FONTS, LOGO, OUT, bahtWordsEn, bahtWordsLo, bahtWordsTh, company, computeTotals, formatMinor, quote } from './quotation.mjs'

const MM = 72 / 25.4
const PAGE = { w: 595.28, h: 841.89, left: 14 * MM, right: 14 * MM, top: 14 * MM, bottom: 18 * MM }
const CONTENT_W = PAGE.w - PAGE.left - PAGE.right
const BLUE = '#0b4f8a'
const SIZE = 9.5
const LEADING = 1.45

/** Splits text into [font, text] runs: Lao (with the spaces between Lao words) → Phetsarath, the rest → Sarabun. */
function runsOf(s, bold = false) {
  const runs = []
  for (const part of s.split(/([຀-໿]+(?:[ ]+[຀-໿]+)*)/u)) {
    if (!part) continue
    const lao = /[຀-໿]/.test(part)
    runs.push([lao ? (bold ? 'loBold' : 'lo') : bold ? 'thBold' : 'th', part])
  }
  return runs
}
function widthMixed(doc, s, bold, size) {
  return runsOf(s, bold).reduce((w, [f, t]) => w + doc.font(f).fontSize(size).widthOfString(t), 0)
}
function drawMixed(doc, s, x, y, bold, size, color) {
  let cx = x
  for (const [f, t] of runsOf(s, bold)) {
    doc.font(f).fontSize(size).fillColor(color).text(t, cx, y, { lineBreak: false })
    cx += doc.widthOfString(t)
  }
}

// ─── B2 line breaker ─────────────────────────────────────────────────────────────────────────────────────────
// ICU's word break iterator picks the Lao or Thai dictionary by script, so one segmenter serves both.
const segWord = new Intl.Segmenter('lo', { granularity: 'word' })
const segGr = new Intl.Segmenter('lo', { granularity: 'grapheme' })
function breakUnits(text) {
  // Word-like pieces; spaces stay attached to the preceding piece so they can be dropped at line ends.
  const units = []
  for (const { segment } of segWord.segment(text)) {
    if (/^\s+$/.test(segment) && units.length) units[units.length - 1] += segment
    else units.push(segment)
  }
  return units
}
function wrapB2(doc, text, width, bold, size) {
  const lines = []
  let line = ''
  const fits = s => widthMixed(doc, s.trimEnd(), bold, size) <= width
  for (const unit of breakUnits(text)) {
    if (fits(line + unit)) { line += unit; continue }
    if (line) { lines.push(line.trimEnd()); line = '' }
    if (fits(unit)) { line = unit; continue }
    for (const { segment } of segGr.segment(unit)) { // too long for one line: break between grapheme clusters
      if (fits(line + segment)) line += segment
      else { lines.push(line.trimEnd()); line = segment }
    }
  }
  if (line.trim()) lines.push(line.trimEnd())
  return lines
}

function render(variant) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: PAGE.top, bottom: 0, left: PAGE.left, right: PAGE.right }, bufferPages: true, info: { Title: `Quotation ${quote.number}` } })
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, file)
  if (variant === 'B3') for (const name of ['lo', 'loBold']) delete doc.font(name)._font.font.directory.tables.morx
  let y = PAGE.top
  const bottomLimit = PAGE.h - PAGE.bottom

  // B measures by laying the text out in a scratch document (pdfkit cannot measure multi-font text otherwise).
  const scratch = new PDFDocument({ size: [2000, 100_000], margins: { top: 0, bottom: 0, left: 0, right: 0 } })
  for (const [name, file] of Object.entries(FONTS)) scratch.registerFont(name, file)
  function nativeText(target, str, x, yy, width, bold, size, color, align) {
    const runs = runsOf(str, bold)
    target.fontSize(size)
    const lineGap = size * LEADING - size * 1.2
    runs.forEach(([f, t], i) => {
      const opts = { width, align, lineGap, continued: i < runs.length - 1 }
      target.font(f).fontSize(size).fillColor(color)
      if (i === 0) target.text(t, x, yy, opts)
      else target.text(t, opts)
    })
    return target.y - yy
  }

  /** Draws text in a box and returns its height. */
  function text(str, x, yy, width, { bold = false, size = SIZE, color = '#1a1a1a', align = 'left', measureOnly = false } = {}) {
    const lineH = size * LEADING
    if (variant === 'B') {
      const h = nativeText(scratch, str, 0, 0, width, bold, size, color, align)
      if (!measureOnly) nativeText(doc, str, x, yy, width, bold, size, color, align)
      return h
    }
    const lines = wrapB2(doc, str, width, bold, size)
    if (!measureOnly) lines.forEach((ln, i) => {
      const w = widthMixed(doc, ln, bold, size)
      const dx = align === 'right' ? width - w : align === 'center' ? (width - w) / 2 : 0
      drawMixed(doc, ln, x + dx, yy + i * lineH, bold, size, color)
    })
    return lines.length * lineH
  }
  const ensure = h => { if (y + h > bottomLimit) { doc.addPage(); y = PAGE.top } }

  // Header
  doc.image(LOGO, PAGE.left, y, { height: 34 })
  const hx = PAGE.left + 100
  let hy = y
  hy += text(company.name, hx, hy, 260, { bold: true, size: 13, color: BLUE })
  hy += text(company.tagline, hx, hy, 260, { color: '#555' })
  hy += text(`${company.email} · ${company.phone}`, hx, hy, 260)
  const th = text('ໃບສະເໜີລາຄາ / QUOTATION', PAGE.left + CONTENT_W - 190, y, 190, { bold: true, size: 14, align: 'right' })
  const nh = text(quote.number, PAGE.left + CONTENT_W - 190, y + th, 190, { align: 'right' })
  y = Math.max(hy, y + th + nh, y + 40) + 4
  doc.moveTo(PAGE.left, y).lineTo(PAGE.left + CONTENT_W, y).lineWidth(2).strokeColor(BLUE).stroke()
  y += 8

  // Customer + terms boxes
  const cw = CONTENT_W * 0.58, tw = CONTENT_W - cw - 8
  const cust = [['ລູກຄ້າ / Customer', true], [quote.customer.nameLo], [quote.customer.nameEn], [quote.customer.address], [`${quote.customer.contact} · ${quote.customer.phone}`]]
  const terms = [`ວັນທີ / Date: ${quote.date}`, `ໃຊ້ໄດ້ຮອດ / Valid until: ${quote.validUntil} (${quote.validDays} ວັນ / days)`, `ສະກຸນເງິນ / Currency: ${quote.currency} · ລາຄາບໍ່ລວມ VAT / Prices excl. VAT`, `ການຊຳລະ / Payment: ${quote.paymentTerms}`, `ການສົ່ງ / Delivery: ${quote.deliveryTerms}`]
  let cy = y + 5, ty = y + 5
  for (const [s, b] of cust) cy += text(s, PAGE.left + 6, cy, cw - 12, { bold: !!b })
  drawMixed(doc, 'SAMPLE', PAGE.left + 6 + widthMixed(doc, 'ລູກຄ້າ / Customer ', true, SIZE), y + 5, true, SIZE, '#b00020')
  for (const s of terms) ty += text(s, PAGE.left + cw + 14, ty, tw - 12)
  const boxH = Math.max(cy, ty) - y + 5
  doc.lineWidth(0.8).strokeColor('#cccccc').rect(PAGE.left, y, cw, boxH).stroke().rect(PAGE.left + cw + 8, y, tw, boxH).stroke()
  y += boxH + 10

  // Items table
  const cols = [16, 0, 40, 50, 70, 40, 70]
  cols[1] = CONTENT_W - cols.reduce((a, b) => a + b, 0)
  const xs = cols.reduce((acc, w, i) => [...acc, acc[i] + w], [PAGE.left])
  const headers = ['#', 'ລາຍການ / Description', 'ຈຳນວນ\nQty', 'ຫົວໜ່ວຍ\nUnit', 'ລາຄາ/ໜ່ວຍ\nUnit price', 'ສ່ວນຫຼຸດ\nDisc.', 'ລວມ\nAmount']
  const pad = 4
  function row(cells, { bold = false, fill } = {}) {
    const heights = cells.map((c, i) => (Array.isArray(c) ? c : [c]).reduce((h, part) => h + text(part, 0, 0, cols[i] - 2 * pad, { bold, measureOnly: true }), 0))
    const h = Math.max(...heights) + 2 * pad
    return { h, draw: () => {
      if (fill) doc.rect(PAGE.left, y, CONTENT_W, h).fill(fill)
      cells.forEach((c, i) => {
        let cyy = y + pad
        const align = i >= 4 || i === 2 ? 'right' : i === 3 || i === 0 ? 'center' : 'left'
        for (const part of Array.isArray(c) ? c : [c]) cyy += text(part, xs[i] + pad, cyy, cols[i] - 2 * pad, { bold, align, color: part === c[0] && i === 1 && Array.isArray(c) ? BLUE : '#1a1a1a' })
        doc.lineWidth(0.6).strokeColor('#cccccc').rect(xs[i], y, cols[i], h).stroke()
      })
      y += h
    } }
  }
  const header = () => {
    const r = row(headers.map(hd => hd.split('\n')), { bold: true, fill: '#eef3f8' })
    r.draw()
  }
  header()
  const t = computeTotals()
  const m = x => formatMinor(x, quote.decimals)
  t.lines.forEach((l, i) => {
    const r = row([String(i + 1), [l.sku, l.en, l.lo, l.th], String(l.qty), l.unit, m(BigInt(l.priceMinor)), l.discountBp ? `${(l.discountBp / 100).toFixed(2)}%` : '—', m(l.totalMinor)])
    if (y + r.h > bottomLimit) { doc.addPage(); y = PAGE.top; header() }
    r.draw()
  })

  // Totals
  y += 6
  const totals = [['ລວມ / Subtotal', m(t.subtotal)], ['ສ່ວນຫຼຸດ / Discount', `−${m(t.discount)}`], ['ລວມຫຼັງສ່ວນຫຼຸດ / Net', m(t.net)], [`VAT ${quote.vatRateBp / 100}%`, m(t.vat)], [`ລວມທັງໝົດ / Total (${quote.currency})`, m(t.total)]]
  const tx = PAGE.left + CONTENT_W * 0.54, tW = CONTENT_W * 0.46
  for (const [label, value] of totals) {
    ensure(SIZE * LEADING + 8)
    text(label, tx + 4, y + 3, tW * 0.62, { bold: true })
    text(value, tx + tW * 0.62, y + 3, tW * 0.38 - 4, { align: 'right', bold: label.startsWith('ລວມທັງໝົດ') })
    doc.lineWidth(0.6).strokeColor('#cccccc').rect(tx, y, tW, SIZE * LEADING + 6).stroke()
    y += SIZE * LEADING + 6
  }

  // Amount in words
  y += 8
  const words = [`ຈຳນວນເງິນເປັນຕົວໜັງສື: ${bahtWordsLo(t.total)}`, `Amount in words: ${bahtWordsEn(t.total)}`, `จำนวนเงินตัวอักษร: ${bahtWordsTh(t.total)}`]
  const wh = words.reduce((h, s) => h + text(s, 0, 0, CONTENT_W - 12, { measureOnly: true }), 0) + 10
  ensure(wh)
  let wy = y + 5
  for (const s of words) wy += text(s, PAGE.left + 6, wy, CONTENT_W - 12)
  doc.lineWidth(0.8).strokeColor('#cccccc').rect(PAGE.left, y, CONTENT_W, wh).stroke()
  y += wh + 10

  // Scope / terms in two narrow columns
  const colW = (CONTENT_W - 12) / 2
  const left = [['ຂອບເຂດວຽກ / Scope', true], [quote.scopeLo]]
  const right = [['ເງື່ອນໄຂ / Terms', true], [quote.inclusionsLo], [quote.exclusionsLo], [quote.noteTh]]
  const colH = list => list.reduce((h, [s, b]) => h + text(s, 0, 0, colW, { bold: !!b, measureOnly: true }) + 4, 0)
  ensure(Math.max(colH(left), colH(right)))
  let ly = y, ry = y
  for (const [s, b] of left) ly += text(s, PAGE.left, ly, colW, { bold: !!b, color: b ? BLUE : '#1a1a1a' }) + 4
  for (const [s, b] of right) ry += text(s, PAGE.left + colW + 12, ry, colW, { bold: !!b, color: b ? BLUE : '#1a1a1a' }) + 4
  y = Math.max(ly, ry) + 20

  // Signatures
  ensure(60)
  const sw = (CONTENT_W - 36) / 3
  ;['ຜູ້ສະເໜີລາຄາ / Prepared by', 'ຜູ້ອະນຸມັດ / Approved by', 'ລູກຄ້າຢືນຢັນ / Customer acceptance'].forEach((s, i) => {
    const sx = PAGE.left + i * (sw + 18)
    doc.moveTo(sx, y + 18).lineTo(sx + sw, y + 18).lineWidth(0.8).strokeColor('#333333').stroke()
    text(s, sx, y + 22, sw, { align: 'center' })
    text('ວັນທີ / Date ........', sx, y + 22 + SIZE * LEADING, sw, { align: 'center' })
  })

  // Footer on every page
  const range = doc.bufferedPageRange()
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p)
    const s = `Quotation ${quote.number} · Page ${p + 1}`
    drawMixed(doc, s, PAGE.left + (CONTENT_W - widthMixed(doc, s, false, 8)) / 2, PAGE.h - 10 * MM, false, 8, '#555555')
  }
  return doc
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  for (const variant of ['B', 'B2', 'B3']) {
    const times = []
    let bytes = 0
    for (let i = 0; i < 5; i++) {
      const file = path.join(OUT, `quotation-${variant.toLowerCase()}-pdfkit${{ B: '', B2: '-segmenter', B3: '-segmenter-ot' }[variant]}.pdf`)
      const s = performance.now()
      const doc = render(variant)
      await new Promise((resolve, reject) => {
        const out = createWriteStream(file)
        out.on('finish', resolve).on('error', reject)
        doc.pipe(out)
        doc.end()
      })
      times.push(Math.round(performance.now() - s))
      bytes = (await import('node:fs')).statSync(file).size
    }
    const stats = { approach: variant, renderMs: times, bytes }
    writeFileSync(path.join(OUT, `stats-${variant.toLowerCase()}.json`), JSON.stringify(stats, null, 2))
    console.log(JSON.stringify(stats))
  }
}

await main()
