import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { authExactTranslations, authMessageTemplates } from '../../authTranslations'
import { exactOnly, fromEnglish, messageTemplates } from '../dictionaries'
import { CUSTOMER_STATUS_PHRASES, INVALID_STATUS_TEMPLATE, invalidStatusMessage, type CustomerStatusName } from '../../../server/src/auth/customerStatusText'
import { createTranslator, isSingleWordKey } from '../translateText'
import { STAFF_TEXTS } from '../../admin/staffTexts'
import { ROLE_LABELS, STATUS_LABELS } from '../../admin/staffRules'
import { AUDIT_TEXTS, CATEGORY_LABELS, OUTCOME_LABELS } from '../../admin/auditTexts'
import { METHOD_LABELS, OPTION_STATUS_LABELS, SHIPPING_TEXTS } from '../../admin/shippingTexts'

const { translate } = createTranslator({ fromEnglish, exactOnly, templates: messageTemplates })
const LANGS = ['lo', 'th'] as const

describe('display translation: short words never leak into unrelated English text', () => {
  // Sentences without their own translation that contain words which are dictionary or Phase 1E keys.
  const sentences = [
    'All products are ready for dispatch today',
    'Our team will contact you next week',
    'Done means the work is finished and approved',
    'Next generation pumps arrive soon',
    'Show 24 per page',
    'Assign a reason and refresh the list when you are done',
    'Please wait while customers are invited to the active team',
    'The Teamwork and Allocation reports are Done-ready',
  ]

  it('leaves untranslated sentences in clean English in every language', () => {
    for (const sentence of sentences) {
      for (const lang of LANGS) expect(translate(sentence, lang), `${lang}: ${sentence}`).toBe(sentence)
      expect(translate(sentence, 'en')).toBe(sentence)
    }
  })

  it('does not touch longer words that merely contain a key ("Teamwork", "Allocation", "Nextcloud")', () => {
    for (const lang of LANGS) {
      for (const word of ['Teamwork', 'Allocation', 'Nextcloud', 'Undone', 'Activeness']) expect(translate(word, lang)).toBe(word)
    }
  })

  it('still translates the short labels themselves as whole texts', () => {
    expect(translate('Team', 'lo')).toBe(authExactTranslations.Team!.lo)
    expect(translate('Team', 'th')).toBe(authExactTranslations.Team!.th)
    expect(translate('Done', 'th')).toBe(authExactTranslations.Done!.th)
    expect(translate('  Assign  ', 'lo')).toBe(`  ${authExactTranslations.Assign!.lo}  `)
    // Existing shared translations win over the exact-only table (behaviour preserved).
    expect(translate('All', 'th')).toBe(fromEnglish.th.All)
    expect(translate('Next', 'th')).toBe(fromEnglish.th.Next)
  })

  it('keeps translating texts made only of known words, as before', () => {
    expect(translate('12 items', 'th')).toBe(`12 ${fromEnglish.th.items}`)
    expect(translate('Subtotal ({code})', 'th')).not.toContain('Subtotal')
    expect(translate('Subtotal ({code})', 'th')).toContain('{code}')
  })

  it('never substitutes Phase 1E (exact-only) keys inside longer text', () => {
    const exactKeys = Object.keys(authExactTranslations).filter(key => !(key in fromEnglish.th) && isSingleWordKey(key))
    expect(exactKeys.length).toBeGreaterThan(10)
    for (const key of exactKeys) {
      const sentence = `Click ${key} before the deadline`
      for (const lang of LANGS) expect(translate(sentence, lang), `${lang}: ${sentence}`).toBe(sentence)
    }
  })

  it('round-trips every Phase 1E label back to the same English text (no clash with existing translations)', () => {
    // Same meaning, different wording of an older translation: acceptable when switching back to English.
    const synonyms: Record<string, string[]> = { Reject: ['decline'] }
    const clashes: string[] = []
    for (const [english, local] of Object.entries(authExactTranslations)) {
      for (const lang of LANGS) {
        if (fromEnglish[lang][english] !== undefined) continue // an existing translation is used; nothing new to check
        const back = translate(local[lang], 'en').toLowerCase()
        if (back !== english.toLowerCase() && !(synonyms[english] ?? []).includes(back)) clashes.push(`${lang}: "${english}" -> "${local[lang]}" -> "${back}"`)
      }
    }
    expect(clashes).toEqual([])
  })

  it('uses the existing wording for concepts the app already translates (one term per concept)', () => {
    // Phase 1E screens reuse these existing labels instead of adding near-duplicates with other casing.
    for (const key of ['Current Password', 'New Password', 'Confirm New Password', 'First Name', 'Last Name', 'Sign Out']) {
      for (const lang of LANGS) expect(translate(key, lang), `${lang}: ${key}`).not.toBe(key)
    }
    const nearDuplicates = Object.keys(authExactTranslations).filter(key =>
      LANGS.some(lang => Object.keys(fromEnglish[lang]).some(existing => existing !== key && existing.toLowerCase() === key.toLowerCase())),
    )
    expect(nearDuplicates).toEqual([])
  })

  it('translates every message the authentication API can show to a person (EN/LO/TH)', () => {
    // Collect the message of every `new ApiError(status, 'code', 'message')` in server/src (also template literals
    // using the privileged namespace suffix), plus the server's generic envelopes.
    const serverDir = new URL('../../../server/src/', import.meta.url)
    // master/routes.ts is the public master data API (P1-05); the other master files are command-line import only.
    // shipping/ is the shipping API (P1-06): its route errors and the request-body messages of validation.ts.
    const files = [
      'errors.ts',
      'master/routes.ts',
      ...readdirSync(new URL('auth/', serverDir)).filter(name => name.endsWith('.ts')).map(name => `auth/${name}`),
      ...readdirSync(new URL('shipping/', serverDir)).filter(name => name.endsWith('.ts')).map(name => `shipping/${name}`),
    ]
    const messages = new Set<string>()
    for (const file of files) {
      const text = readFileSync(new URL(file, serverDir), 'utf8')
      for (const match of text.matchAll(/new ApiError\(\s*\d{3},\s*'[a-z_]+',\s*(?:'([^'\\]*)'|`([^`]*)`)/g)) {
        const message = (match[1] ?? match[2] ?? '').replace(/\$\{PRIVILEGED_EMAIL_SUFFIX\}/g, '@admin.nblao.invalid')
        if (!message.includes('${')) messages.add(message) // messages with other runtime values are not translatable whole
      }
      for (const match of text.matchAll(/message: '([^'\\]+)'/g)) messages.add(match[1]!)
    }
    expect(messages.size).toBeGreaterThan(40)
    const missing: string[] = []
    for (const message of messages) {
      for (const lang of LANGS) if (translate(message, lang) === message) missing.push(`${lang}: ${message}`)
    }
    expect(missing).toEqual([])
  })

  it('translates the runtime account-status message for every status through a template (EN/LO/TH)', () => {
    const template = authMessageTemplates[0]!
    // Same wording and the same closed list of status phrases as the server.
    expect(template.en).toBe(INVALID_STATUS_TEMPLATE)
    expect(Object.keys(template.params.status!).sort()).toEqual(Object.values(CUSTOMER_STATUS_PHRASES).sort())
    const statuses = Object.keys(CUSTOMER_STATUS_PHRASES) as CustomerStatusName[]
    expect(statuses).toEqual(['INVITED', 'PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED'])
    const rendered = new Set<string>()
    for (const status of statuses) {
      const message = invalidStatusMessage(status)
      const phrase = template.params.status![CUSTOMER_STATUS_PHRASES[status]]!
      expect(translate(message, 'en'), status).toBe(message)
      for (const lang of LANGS) {
        const expected = template[lang].replace('{status}', phrase[lang])
        expect(translate(message, lang), `${lang} ${status}`).toBe(expected)
        expect(translate(`  ${message} `, lang)).toBe(`  ${expected} `) // surrounding whitespace kept
        expect(expected).not.toMatch(/[A-Za-z]/) // fully translated, no English words left
        expect(translate(expected, 'en'), `${lang} ${status} back to English`).toBe(message)
        rendered.add(expected)
      }
    }
    expect(rendered.size).toBe(statuses.length * LANGS.length) // every status reads differently
  })

  it('never applies the status template to anything but the whole, exact message', () => {
    const notTemplates = [
      'This action is not possible while the account is archived.', // not one of the statuses
      'This action is not possible while the account is ACTIVE.', // raw code instead of the phrase
      'this action is not possible while the account is active.', // different case
      'This action is not possible while the account is active', // missing full stop
      'Note: This action is not possible while the account is active.', // inside a longer text
      'This action is not possible while the account is active. Contact NB LAO.',
      'This action is not possible while the account is active or suspended.',
    ]
    const plain = createTranslator({ fromEnglish, exactOnly }).translate
    for (const text of notTemplates) {
      for (const lang of LANGS) expect(translate(text, lang), `${lang}: ${text}`).toBe(plain(text, lang))
    }
    // The status words alone are not translated by the template either.
    for (const word of Object.values(CUSTOMER_STATUS_PHRASES)) {
      for (const lang of LANGS) expect(translate(word, lang)).toBe(plain(word, lang))
    }
  })

  it('has a Lao and a Thai translation for every Phase 1E entry', () => {
    for (const [english, local] of Object.entries(authExactTranslations)) {
      expect(local.lo.trim(), english).not.toBe('')
      expect(local.th.trim(), english).not.toBe('')
      expect(local.lo, english).not.toBe(english)
    }
  })
})

describe('Admin › Staff screen texts (P1-03)', () => {
  it('translates every static text and status label of the staff screen into Lao and Thai', () => {
    const missing: string[] = []
    for (const text of [...Object.values(STAFF_TEXTS), ...Object.values(STATUS_LABELS)]) {
      for (const lang of LANGS) if (translate(text, lang) === text) missing.push(`${lang}: ${text}`)
    }
    expect(missing).toEqual([])
  })

  // Lao terms the developer ruled out, with the one to use instead.
  const RETIRED_LAO_TERMS = [
    { retired: 'ເຂົ້າສູ່ລະບົບ', use: 'ເຂົ້າລະບົບ', concept: 'sign in' },
    { retired: 'ບົດບາດ', use: 'ໜ້າທີ່', concept: 'role' },
  ]
  const srcDir = new URL('../../', import.meta.url)
  const sourceFiles = (readdirSync(srcDir, { recursive: true }) as string[])
    .filter(name => /\.(ts|tsx)$/.test(name) && !name.includes('__tests__'))
    .map(name => ({ name, text: readFileSync(new URL(name.replace(/\\/g, '/'), srcDir), 'utf8') }))

  for (const { retired, use, concept } of RETIRED_LAO_TERMS) {
    it(`uses "${use}" for ${concept}, never "${retired}", anywhere in the frontend source`, () => {
      const offenders = sourceFiles.filter(file => file.text.includes(retired)).map(file => file.name)
      expect(offenders).toEqual([])
    })
  }

  // Role names stay in English in every language. The page translator would otherwise turn "Sales" into the Lao/Thai
  // menu word for selling ("Sales & Promotions"), so role names must sit inside data-i18n-skip.
  it('needs data-i18n-skip for role names: the page translator would change at least one of them', () => {
    const changed = Object.values(ROLE_LABELS).filter(label => LANGS.some(lang => translate(label, lang) !== label))
    expect(changed).toContain('Sales')
  })

  it('renders role names only through RoleName / RoleOption, which skip page translation', () => {
    const posix = (name: string) => name.replace(/\\/g, '/')
    const offenders = sourceFiles
      .filter(file => !['admin/shared.tsx', 'admin/staffRules.ts'].includes(posix(file.name)))
      .filter(file => /ROLE_LABELS\s*\[/.test(file.text))
      .map(file => file.name)
    expect(offenders).toEqual([])

    const shared = sourceFiles.find(file => posix(file.name) === 'admin/shared.tsx')!.text
    for (const component of ['RoleName', 'RoleOption']) {
      const body = shared.match(new RegExp(`export function ${component}\\b[\\s\\S]*?\\n}`))?.[0] ?? ''
      expect(body, component).toContain('ROLE_LABELS[role]')
      expect(body, component).toContain('data-i18n-skip')
    }
  })

  it('shows role names as written in ROLE_LABELS ("Super Admin"), never forced to capitals', () => {
    const offenders = sourceFiles
      .filter(file => /<Role(Name|Option)\b[^>]*\buppercase\b/.test(file.text))
      .map(file => file.name)
    expect(offenders).toEqual([])
  })
})

describe('Admin › Audit log screen texts (P1-04)', () => {
  it('translates every static text, category and outcome label into Lao and Thai', () => {
    const missing: string[] = []
    for (const text of [...Object.values(AUDIT_TEXTS), ...Object.values(CATEGORY_LABELS), ...Object.values(OUTCOME_LABELS)]) {
      for (const lang of LANGS) if (translate(text, lang) === text) missing.push(`${lang}: ${text}`)
    }
    expect(missing).toEqual([])
  })

  it('shows the audit wording, not an older shared-dictionary word for the same English text', () => {
    // Shared dictionaries win over authExactTranslations; plain 'Action' / 'Subject' used to show other words.
    expect(translate(AUDIT_TEXTS.colAction, 'lo')).toBe('ການກະທຳ')
    expect(translate(AUDIT_TEXTS.colSubject, 'lo')).toBe('ເປົ້າໝາຍ')
    expect(translate(AUDIT_TEXTS.colAction, 'th')).toBe('การกระทำ')
    expect(translate(AUDIT_TEXTS.colSubject, 'th')).toBe('เป้าหมาย')
    const shadowed: string[] = []
    for (const text of [...Object.values(AUDIT_TEXTS), ...Object.values(CATEGORY_LABELS), ...Object.values(OUTCOME_LABELS)]) {
      const own = authExactTranslations[text]
      if (!own) continue
      for (const lang of LANGS) if (translate(text, lang) !== own[lang]) shadowed.push(`${lang}: ${text}`)
    }
    expect(shadowed).toEqual([])
  })

  it('writes "ເຫດການ" for event in Lao, never the English word', () => {
    const offenders = Object.entries(authExactTranslations)
      .filter(([, local]) => /\bevents?\b/i.test(local.lo))
      .map(([english]) => english)
    expect(offenders).toEqual([])
  })
})

describe('Admin › Shipping screen texts (P1-06)', () => {
  const texts = [...Object.values(SHIPPING_TEXTS), ...Object.values(METHOD_LABELS), ...Object.values(OPTION_STATUS_LABELS)]

  it('translates every static text, method and option status into Lao and Thai', () => {
    const missing: string[] = []
    for (const text of texts) for (const lang of LANGS) if (translate(text, lang) === text) missing.push(`${lang}: ${text}`)
    expect(missing).toEqual([])
  })

  it('shows the shipping wording, not an older shared-dictionary word for the same English text', () => {
    const shadowed: string[] = []
    for (const text of texts) {
      const own = authExactTranslations[text]
      if (!own) continue // an existing shared label (e.g. "Save Changes"), checked by the test above
      for (const lang of LANGS) if (translate(text, lang) !== own[lang]) shadowed.push(`${lang}: ${text} → ${translate(text, lang)}`)
    }
    expect(shadowed).toEqual([])
  })

  it('uses the agreed Lao terms for the main shipping concepts', () => {
    expect(translate(SHIPPING_TEXTS.contactQuote, 'lo')).toBe('ຕິດຕໍ່ເພື່ອສອບຖາມຄ່າສົ່ງ')
    expect(translate(SHIPPING_TEXTS.contactQuote, 'th')).toBe('ติดต่อเพื่อสอบถามค่าจัดส่ง')
    expect(translate(SHIPPING_TEXTS.remoteArea, 'lo')).toBe('ເຂດຫ່າງໄກ')
    expect(translate(SHIPPING_TEXTS.wholeProvince, 'lo')).toBe('ທັງແຂວງ')
    expect(translate(SHIPPING_TEXTS.wholeProvince, 'th')).toBe('ทั้งแขวง')
    expect(translate(METHOD_LABELS.PICKUP, 'lo')).toBe('ຈຸດຮັບເອງ')
    expect(translate(METHOD_LABELS.CARRIER_BRANCH, 'lo')).toBe('ຝາກບໍລິສັດຂົນສົ່ງ (ຮັບທີ່ສາຂາ)')
    expect(translate(METHOD_LABELS.DELIVERY, 'lo')).toBe('NB LAO ສົ່ງເຖິງທີ່')
  })
})
