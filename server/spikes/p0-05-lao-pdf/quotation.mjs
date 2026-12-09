// Sample quotation shared by every renderer. Company header = real NB LAO details; the customer is fictitious (SAMPLE).
// Money is integer minor units (THB, 2 decimals), as in docs/design/data-model-mvp.md.
import path from 'node:path'

export const ROOT = import.meta.dirname
export const FONTS = {
  lo: path.join(ROOT, 'fonts/Phetsarath-Regular.ttf'),
  loBold: path.join(ROOT, 'fonts/Phetsarath-Bold.ttf'),
  th: path.join(ROOT, 'fonts/Sarabun-Regular.ttf'),
  thBold: path.join(ROOT, 'fonts/Sarabun-Bold.ttf'),
}
export const LOGO = path.resolve(ROOT, '../../../public/nb-lao-logo.png')
export const OUT = path.join(ROOT, 'out')

export const company = {
  name: 'NB LAO SOLE LIMITED COMPANY',
  tagline: 'Engineering · Industrial · Energy Solutions',
  email: 'somdeth@nblao-service.com',
  phone: '(+856 20) 9853 9694',
}

export const quote = {
  number: 'NBL-Q-2612-001',
  date: '09/12/2026',
  validUntil: '07/02/2027',
  validDays: 60,
  currency: 'THB',
  decimals: 2,
  paymentTerms: 'Credit 30 days',
  deliveryTerms: 'DDP – site',
  vatRateBp: 1000, // provisional (D-03)
  customer: {
    sample: true,
    nameLo: 'ບໍລິສັດ ຕົວຢ່າງ ກໍ່ສ້າງ ຈຳກັດ',
    nameEn: 'Sample Construction Co., Ltd.',
    address: 'ບ້ານ ຕົວຢ່າງ, ເມືອງ ໄຊເສດຖາ, ນະຄອນຫຼວງວຽງຈັນ',
    contact: 'ທ່ານ ສົມມຸດ ຕົວຢ່າງ (Mr. Sample)',
    phone: '(+856 20) 0000 0000',
  },
  lines: [
    { sku: 'EE-TRF-001', en: 'High-Voltage Power Transformer 1,000 kVA, ONAN', lo: 'ໝໍ້ແປງໄຟຟ້າແຮງສູງ 1,000 kVA', th: 'หม้อแปลงไฟฟ้ากำลังแรงสูง 1,000 kVA', qty: 1, unit: 'ໜ່ວຍ / unit', priceMinor: 98_500_000, discountBp: 0 },
    { sku: 'CA-PWR-006', en: 'Heavy-Duty Power Cable 185 mm², 3 Core', lo: 'ສາຍໄຟກຳລັງສຳລັບງານໜັກ 185 mm²', th: 'สายไฟกำลังงานหนัก 185 mm²', qty: 250, unit: 'ແມັດ / m', priceMinor: 125_000, discountBp: 0 },
    { sku: 'EE-MCB-008', en: 'Circuit Breaker — Molded Case 400 A, 3P', lo: 'ເບຣກເກີແບບກ່ອງຫຼໍ່ 400 A', th: 'เซอร์กิตเบรกเกอร์ — แบบโมลเคส 400 A', qty: 4, unit: 'ອັນ / pc', priceMinor: 3_850_000, discountBp: 500 },
    { sku: 'EE-MCC-003', en: 'Low Voltage MCC Panel 1,600 A, IP54', lo: 'ຕູ້ MCC ແຮງດັນຕ່ຳ 1,600 A', th: 'ตู้ MCC แรงดันต่ำ 1,600 A', qty: 1, unit: 'ຕູ້ / set', priceMinor: 58_800_000, discountBp: 0 },
    { sku: 'IM-PMP-009', en: 'Industrial Rotary Pump, 1-1/4" BSP', lo: 'ປ້ຳໝູນອຸດສາຫະກຳ', th: 'ปั๊มโรตารีอุตสาหกรรม', qty: 2, unit: 'ໜ່ວຍ / unit', priceMinor: 12_675_000, discountBp: 0 },
    { sku: 'PE-GEN-011', en: 'Rotary Screw Generator Set, Sound-Attenuated Canopy', lo: 'ຊຸດເຄື່ອງປັ່ນໄຟກາຊວນ', th: 'ชุดเครื่องกำเนิดไฟฟ้าแบบโรตารีสกรู', qty: 1, unit: 'ຊຸດ / set', priceMinor: 204_000_000, discountBp: 300 },
    { sku: 'TE-CLM-007', en: 'Digital Clamp Meter + iFlex Probe', lo: 'ຄລາມມິເຕີດິຈິຕອນ', th: 'แคลมป์มิเตอร์ดิจิทัล', qty: 2, unit: 'ອັນ / pc', priceMinor: 1_490_025, discountBp: 0 },
    { sku: 'SF-PPE-005', en: 'PPE Safety Helmet Set, White', lo: 'ຊຸດໝວກນິລະໄພ PPE ສີຂາວ', th: 'ชุดหมวกนิรภัย PPE สีขาว', qty: 50, unit: 'ຊຸດ / set', priceMinor: 67_500, discountBp: 0 },
  ],
  scopeLo: 'ສະໜອງ ແລະ ຕິດຕັ້ງໝໍ້ແປງໄຟຟ້າແຮງສູງພ້ອມອຸປະກອນປ້ອງກັນ ລວມທັງການທົດສອບກ່ອນມອບຮັບວຽກຢູ່ສະຖານທີ່ຂອງລູກຄ້າ ຕາມມາດຕະຖານ IEC 60076 ແລະ ຂໍ້ກຳນົດຂອງລັດວິສາຫະກິດໄຟຟ້າລາວ. ພະນັກງານວິສະວະກອນຂອງບໍລິສັດຈະປະຈຳຢູ່ໜ້າວຽກຕະຫຼອດໄລຍະການຕິດຕັ້ງ ແລະ ຝຶກອົບຮົມການນຳໃຊ້ໃຫ້ພະນັກງານຂອງລູກຄ້າເປັນເວລາສອງວັນ.',
  inclusionsLo: 'ລວມ: ການຂົນສົ່ງເຖິງໜ້າວຽກ, ການຕິດຕັ້ງ, ການທົດສອບ, ເອກະສານຄູ່ມືພາສາລາວ ແລະ ພາສາອັງກິດ, ການຮັບປະກັນສິນຄ້າສິບສອງເດືອນນັບແຕ່ວັນມອບຮັບ.',
  exclusionsLo: 'ບໍ່ລວມ: ວຽກໂຍທາ, ການຂຸດຮ່ອງສາຍໄຟ, ຄ່າທຳນຽມຂໍອະນຸຍາດຈາກເຈົ້າໜ້າທີ່ທ້ອງຖິ່ນ ແລະ ອາກອນມູນຄ່າເພີ່ມ.',
  noteTh: 'หมายเหตุ: ราคานี้ยังไม่รวมภาษีมูลค่าเพิ่ม ใบเสนอราคามีอายุ 60 วันนับจากวันที่ออก การชำระเงินภายใน 30 วันหลังจากได้รับใบแจ้งหนี้',
}

// ─── Totals (integer arithmetic, round half up) ─────────────────────────────────────────────────────────────
const roundDiv = (num, den) => (num * 2n + den) / (den * 2n)
export function computeLines(q = quote) {
  return q.lines.map(l => {
    const gross = BigInt(l.priceMinor) * BigInt(l.qty)
    const discount = roundDiv(gross * BigInt(l.discountBp), 10_000n)
    return { ...l, grossMinor: gross, discountMinor: discount, totalMinor: gross - discount }
  })
}
export function computeTotals(q = quote) {
  const lines = computeLines(q)
  const subtotal = lines.reduce((s, l) => s + l.grossMinor, 0n)
  const discount = lines.reduce((s, l) => s + l.discountMinor, 0n)
  const net = subtotal - discount
  const vat = roundDiv(net * BigInt(q.vatRateBp), 10_000n)
  return { lines, subtotal, discount, net, vat, total: net + vat }
}

export function formatMinor(minor, decimals = 2) {
  const s = minor.toString().padStart(decimals + 1, '0')
  const int = s.slice(0, s.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return decimals ? `${int}.${s.slice(-decimals)}` : int
}

// ─── Amount in words (Lao / Thai share the same structure: ສິບ/ຊາວ/ເອັດ, ຮ້ອຍ, ພັນ, ໝື່ນ, ແສນ, ລ້ານ) ─────────────
function siamese(n, d) {
  // n: BigInt >= 0; d: digit words + place words for one language
  if (n === 0n) return d.digits[0]
  const millions = n / 1_000_000n
  const rest = n % 1_000_000n
  let out = millions > 0n ? siamese(millions, d) + d.million : ''
  const places = [d.hundredThousand, d.tenThousand, d.thousand, d.hundred, d.ten, '']
  const digits = rest.toString().padStart(6, '0').split('').map(Number)
  digits.forEach((digit, i) => {
    if (digit === 0) return
    const place = places[i]
    if (i === 4) out += digit === 1 ? d.ten : digit === 2 ? d.twenty : d.digits[digit] + d.ten
    else if (i === 5) out += digit === 1 && (rest >= 10n || millions > 0n) ? d.oneAfterTens : d.digits[digit]
    else out += d.digits[digit] + place
  })
  return out
}
const LO = {
  digits: ['ສູນ', 'ໜຶ່ງ', 'ສອງ', 'ສາມ', 'ສີ່', 'ຫ້າ', 'ຫົກ', 'ເຈັດ', 'ແປດ', 'ເກົ້າ'],
  ten: 'ສິບ', twenty: 'ຊາວ', oneAfterTens: 'ເອັດ', hundred: 'ຮ້ອຍ', thousand: 'ພັນ', tenThousand: 'ໝື່ນ', hundredThousand: 'ແສນ', million: 'ລ້ານ',
}
const TH = {
  digits: ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'],
  ten: 'สิบ', twenty: 'ยี่สิบ', oneAfterTens: 'เอ็ด', hundred: 'ร้อย', thousand: 'พัน', tenThousand: 'หมื่น', hundredThousand: 'แสน', million: 'ล้าน',
}
export function bahtWordsLo(minor) {
  const baht = minor / 100n, satang = minor % 100n
  return `${siamese(baht, LO)}ບາດ${satang ? siamese(satang, LO) + 'ສະຕາງ' : 'ຖ້ວນ'}`
}
export function bahtWordsTh(minor) {
  const baht = minor / 100n, satang = minor % 100n
  return `${siamese(baht, TH)}บาท${satang ? siamese(satang, TH) + 'สตางค์' : 'ถ้วน'}`
}
const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
function en999(n) {
  const h = Math.floor(n / 100), r = n % 100
  const parts = []
  if (h) parts.push(`${EN_ONES[h]} hundred`)
  if (r) parts.push(r < 20 ? EN_ONES[r] : EN_TENS[Math.floor(r / 10)] + (r % 10 ? `-${EN_ONES[r % 10]}` : ''))
  return parts.join(' and ')
}
function enWords(n) {
  if (n === 0n) return 'zero'
  const scales = ['', ' thousand', ' million', ' billion']
  const parts = []
  for (let i = 0; n > 0n; i++, n /= 1000n) {
    const chunk = Number(n % 1000n)
    if (chunk) parts.unshift(en999(chunk) + scales[i])
  }
  return parts.join(' ')
}
export function bahtWordsEn(minor) {
  const baht = minor / 100n, satang = minor % 100n
  const s = `${enWords(baht)} baht${satang ? ` and ${enWords(satang)} satang` : ''} only`
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Every visible string worth checking in the text extracted from a PDF (copy/paste test). */
export function expectedStrings() {
  const t = computeTotals()
  return [
    company.name, company.tagline, company.email, quote.number, 'ໃບສະເໜີລາຄາ', 'QUOTATION',
    quote.customer.nameLo, quote.customer.nameEn, quote.customer.address,
    ...quote.lines.flatMap(l => [l.sku, l.en, l.lo, l.th]),
    quote.scopeLo, quote.inclusionsLo, quote.exclusionsLo, quote.noteTh,
    bahtWordsLo(t.total), bahtWordsEn(t.total), bahtWordsTh(t.total), formatMinor(t.total),
  ]
}
