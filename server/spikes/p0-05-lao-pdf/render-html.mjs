// Approach A: HTML + CSS → PDF with headless Chromium (Playwright, using the locally installed Chrome).
// Text shaping is HarfBuzz; Lao/Thai line breaking is ICU's dictionary break iterator (via `lang`).
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import { chromium } from 'playwright-core'
import { FONTS, LOGO, OUT, bahtWordsEn, bahtWordsLo, bahtWordsTh, company, computeTotals, formatMinor, quote } from './quotation.mjs'

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const url = f => pathToFileURL(f).href

export function html() {
  const t = computeTotals()
  const m = x => formatMinor(x, quote.decimals)
  const rows = t.lines.map((l, i) => `
    <tr>
      <td class="c">${i + 1}</td>
      <td><div class="sku">${esc(l.sku)}</div><div>${esc(l.en)}</div><div lang="lo">${esc(l.lo)}</div><div lang="th" class="th">${esc(l.th)}</div></td>
      <td class="r">${l.qty}</td><td lang="lo" class="c">${esc(l.unit)}</td>
      <td class="r">${m(BigInt(l.priceMinor))}</td>
      <td class="r">${l.discountBp ? (l.discountBp / 100).toFixed(2) + '%' : '—'}</td>
      <td class="r">${m(l.totalMinor)}</td>
    </tr>`).join('')
  return `<!doctype html><html lang="lo"><head><meta charset="utf-8"><style>
  @font-face { font-family: Phetsarath; src: url("${url(FONTS.lo)}"); font-weight: 400; }
  @font-face { font-family: Phetsarath; src: url("${url(FONTS.loBold)}"); font-weight: 700; }
  @font-face { font-family: Sarabun; src: url("${url(FONTS.th)}"); font-weight: 400; }
  @font-face { font-family: Sarabun; src: url("${url(FONTS.thBold)}"); font-weight: 700; }
  @page { size: A4; margin: 14mm 14mm 18mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: Phetsarath, Sarabun; font-size: 9.5pt; line-height: 1.45; color: #1a1a1a; margin: 0; }
  .th, [lang="th"] { font-family: Sarabun, Phetsarath; }
  header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #0b4f8a; padding-bottom: 8px; }
  header img { height: 46px; }
  .co { font-weight: 700; font-size: 13pt; color: #0b4f8a; }
  .tag { color: #555; }
  .title { margin-left: auto; text-align: right; }
  .title h1 { margin: 0; font-size: 15pt; }
  .grid { display: grid; grid-template-columns: 1.4fr 1fr; gap: 10px; margin: 10px 0; }
  .box { border: 1px solid #ccc; padding: 6px 8px; }
  .sample { color: #b00020; font-weight: 700; letter-spacing: 1px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th, td { border: 1px solid #ccc; padding: 4px 5px; vertical-align: top; }
  th { background: #eef3f8; font-weight: 700; }
  .r { text-align: right; white-space: nowrap; } .c { text-align: center; }
  .sku { color: #0b4f8a; font-weight: 700; }
  .totals { width: 46%; margin-left: auto; margin-top: 6px; break-inside: avoid; }
  .totals td:first-child { font-weight: 700; }
  .words { margin-top: 8px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 10px; }
  h3 { margin: 0 0 4px; font-size: 10pt; color: #0b4f8a; }
  .sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 26px; break-inside: avoid; }
  .sign div { border-top: 1px solid #333; padding-top: 4px; text-align: center; }
  </style></head><body>
  <header>
    <img src="${url(LOGO)}" alt="NB LAO">
    <div><div class="co">${esc(company.name)}</div><div class="tag">${esc(company.tagline)}</div>
      <div>${esc(company.email)} · <span style="white-space:nowrap">${esc(company.phone)}</span></div></div>
    <div class="title"><h1>ໃບສະເໜີລາຄາ / QUOTATION</h1><div>${esc(quote.number)}</div></div>
  </header>
  <div class="grid">
    <div class="box"><div><b>ລູກຄ້າ / Customer</b> <span class="sample">SAMPLE</span></div>
      <div>${esc(quote.customer.nameLo)}</div><div>${esc(quote.customer.nameEn)}</div>
      <div>${esc(quote.customer.address)}</div><div>${esc(quote.customer.contact)} · ${esc(quote.customer.phone)}</div></div>
    <div class="box">
      <div>ວັນທີ / Date: ${quote.date}</div>
      <div>ໃຊ້ໄດ້ຮອດ / Valid until: ${quote.validUntil} (${quote.validDays} ວັນ / days)</div>
      <div>ສະກຸນເງິນ / Currency: ${quote.currency} · ລາຄາບໍ່ລວມ VAT / Prices excl. VAT</div>
      <div>ການຊຳລະ / Payment: ${esc(quote.paymentTerms)}</div>
      <div>ການສົ່ງ / Delivery: ${esc(quote.deliveryTerms)}</div></div>
  </div>
  <table>
    <thead><tr><th>#</th><th>ລາຍການ / Description</th><th>ຈຳນວນ<br>Qty</th><th>ຫົວໜ່ວຍ<br>Unit</th>
      <th>ລາຄາ/ໜ່ວຍ<br>Unit price</th><th>ສ່ວນຫຼຸດ<br>Disc.</th><th>ລວມ<br>Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <table class="totals">
    <tr><td>ລວມ / Subtotal</td><td class="r">${m(t.subtotal)}</td></tr>
    <tr><td>ສ່ວນຫຼຸດ / Discount</td><td class="r">−${m(t.discount)}</td></tr>
    <tr><td>ລວມຫຼັງສ່ວນຫຼຸດ / Net</td><td class="r">${m(t.net)}</td></tr>
    <tr><td>VAT ${quote.vatRateBp / 100}%</td><td class="r">${m(t.vat)}</td></tr>
    <tr><td>ລວມທັງໝົດ / Total (${quote.currency})</td><td class="r"><b>${m(t.total)}</b></td></tr>
  </table>
  <div class="box words">
    <div><b>ຈຳນວນເງິນເປັນຕົວໜັງສື:</b> ${esc(bahtWordsLo(t.total))}</div>
    <div><b>Amount in words:</b> ${esc(bahtWordsEn(t.total))}</div>
    <div lang="th" class="th"><b>จำนวนเงินตัวอักษร:</b> ${esc(bahtWordsTh(t.total))}</div>
  </div>
  <div class="cols">
    <div><h3>ຂອບເຂດວຽກ / Scope</h3><p>${esc(quote.scopeLo)}</p></div>
    <div><h3>ເງື່ອນໄຂ / Terms</h3><p>${esc(quote.inclusionsLo)}</p><p>${esc(quote.exclusionsLo)}</p>
      <p lang="th" class="th">${esc(quote.noteTh)}</p></div>
  </div>
  <div class="sign">
    <div>ຜູ້ສະເໜີລາຄາ / Prepared by<br>ວັນທີ / Date ........</div>
    <div>ຜູ້ອະນຸມັດ / Approved by<br>ວັນທີ / Date ........</div>
    <div>ລູກຄ້າຢືນຢັນ / Customer acceptance<br>ວັນທີ / Date ........</div>
  </div>
  </body></html>`
}

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'

async function main() {
  mkdirSync(OUT, { recursive: true })
  const page0 = html()
  const htmlFile = path.join(OUT, 'quotation-a.html')
  writeFileSync(htmlFile, page0)
  const t0 = performance.now()
  const browser = await chromium.launch({ executablePath: CHROME })
  const launchMs = performance.now() - t0
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const times = []
  let pdf
  for (let i = 0; i < 5; i++) {
    const s = performance.now()
    await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    pdf = await page.pdf({
      format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-size:8pt;color:#555;text-align:center;font-family:Arial">Quotation ${quote.number} · Page <span class="pageNumber"></span></div>`,
    })
    times.push(performance.now() - s)
  }
  await browser.close()
  const file = path.join(OUT, 'quotation-a-chromium.pdf')
  writeFileSync(file, pdf)
  const stats = { approach: 'A', launchMs: Math.round(launchMs), renderMs: times.map(Math.round), bytes: pdf.length }
  writeFileSync(path.join(OUT, 'stats-a.json'), JSON.stringify(stats, null, 2))
  console.log(JSON.stringify(stats))
}

if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) await main()
