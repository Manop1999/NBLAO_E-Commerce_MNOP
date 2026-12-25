/*
 * Admin Portal → Shipping in API mode (P1-06): shipping zones with their areas and fees, pickup points, carriers,
 * shipping settings, and a preview of what a customer sees. Super Admin and Admin only (shipping.manage).
 *
 * Nothing is deleted: rows are switched off. Every change sends the version it was based on; when someone else
 * changed the row first, the server answers 409 and the screen reloads. Amounts are typed as normal numbers and sent as
 * integer minor units; weights are typed in kg and sent in grams (shippingRules.ts). The server checks everything again.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiRequestError, authApi, describeError } from '../auth/apiClient'
import { Modal } from '../components/Modal'
import { BLUE, ErrorText, inputClass, inputStyle, NAVY, Notice, smallButton } from './shared'
import {
  areaKey,
  areaOwner,
  emptyRateForm,
  formatFee,
  gramsToKg,
  kgToGrams,
  previewQuery,
  rateBody,
  rateFormFrom,
  SHIPPING_CODE,
  SHIPPING_CURRENCIES,
  type AdminShippingData,
  type AreaChoice,
  type CarrierRow,
  type PickupPointRow,
  type Place,
  type PreviewResult,
  type RateForm,
  type ShippingCurrency,
  type ShippingRateRow,
  type ShippingZoneRow,
} from './shippingRules'
import { METHOD_LABELS, OPTION_STATUS_LABELS, SHIPPING_TEXTS as T } from './shippingTexts'

type Tab = 'zones' | 'pickup' | 'carriers' | 'settings' | 'preview'
type Save = (work: () => Promise<unknown>, done?: () => void) => Promise<boolean>

const labelClass = 'font-ui text-[12px] font-600'
const outline = { border: '1px solid var(--nb-border)', color: '#475569', background: '#fff' }
const muted = { color: 'var(--nb-text-secondary)' }

// ---- master data (provinces and districts, cached for the session) --------------------------------------------------

const districtCache = new Map<string, Place[]>()
let provinceCache: Place[] | null = null

function useProvinces(): Place[] {
  const [items, setItems] = useState<Place[]>(provinceCache ?? [])
  useEffect(() => {
    if (provinceCache) return
    void authApi.get<{ items: Place[] }>('/master/provinces').then(result => {
      provinceCache = result.items
      setItems(result.items)
    }, () => undefined)
  }, [])
  return items
}

function useDistricts(provinceCode: string): Place[] {
  const [items, setItems] = useState<Place[]>(districtCache.get(provinceCode) ?? [])
  useEffect(() => {
    if (!provinceCode) return setItems([])
    const cached = districtCache.get(provinceCode)
    if (cached) return setItems(cached)
    let live = true
    void authApi.get<{ items: Place[] }>(`/master/provinces/${encodeURIComponent(provinceCode)}/districts`).then(result => {
      districtCache.set(provinceCode, result.items)
      if (live) setItems(result.items)
    }, () => undefined)
    return () => {
      live = false
    }
  }, [provinceCode])
  return items
}

const placeName = (place: Place) => `${place.nameLo} · ${place.nameEn}`

// ---- small building blocks ---------------------------------------------------------------------------------------------

function Field({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={labelClass} style={{ color: NAVY }}>{label}</label>
      {children}
      {hint && <p className="font-ui text-[11px]" style={muted}>{hint}</p>}
    </div>
  )
}

function TextInput({ id, value, onChange, required, maxLength = 100, skip, placeholder, inputMode }: { id: string; value: string; onChange: (value: string) => void; required?: boolean; maxLength?: number; skip?: boolean; placeholder?: string; inputMode?: 'decimal' | 'numeric' }) {
  return (
    <input
      id={id}
      value={value}
      onChange={e => onChange(e.target.value)}
      required={required}
      maxLength={maxLength}
      placeholder={placeholder}
      inputMode={inputMode}
      className={inputClass}
      style={inputStyle}
      {...(skip ? { 'data-i18n-skip': true } : {})}
    />
  )
}

function Check({ id, label, checked, onChange, disabled }: { id: string; label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 font-ui text-[12px] cursor-pointer" style={{ color: NAVY }}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

function StateBadge({ active }: { active: boolean }) {
  return (
    <span className="inline-block rounded-sm font-ui text-[10px] font-700 px-1.5 py-0.5" style={active ? { background: '#ecfdf5', color: '#047857' } : { background: '#f1f5f9', color: '#64748b' }}>
      {active ? T.inUse : T.switchedOff}
    </span>
  )
}

function SubmitButton({ busy, label }: { busy: boolean; label: string }) {
  return (
    <button type="submit" disabled={busy} className="rounded-md font-ui text-[13px] font-600 py-2.5 text-white disabled:opacity-50" style={{ background: BLUE }}>
      {busy ? '…' : label}
    </button>
  )
}

function Code({ children }: { children: React.ReactNode }) {
  return <span className="font-mono text-[11px] rounded-sm px-1.5 py-0.5" style={{ background: 'var(--nb-surface)', color: NAVY }} data-i18n-skip>{children}</span>
}

/** Runs a save inside a dialog: shows the error there and closes on success. */
function useDialogSave(save: Save, onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
      onClose()
      await save(async () => undefined)
    } catch (err) {
      setError(errorText(err))
      if (err instanceof ApiRequestError && err.code === 'version_conflict') await save(async () => undefined)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

function errorText(err: unknown): string {
  if (err instanceof ApiRequestError && err.issues.length > 0 && err.code !== 'area_taken') return err.issues.map(issue => issue.message).join(' ')
  if (err instanceof ApiRequestError && err.code === 'area_taken' && err.issues.length > 0) return `${err.message} ${err.issues.map(issue => issue.message).join(', ')}`
  return describeError(err)
}

// ---- zones -------------------------------------------------------------------------------------------------------------

function ZoneDialog({ zone, open, save, onClose }: { zone: ShippingZoneRow | null; open: boolean; save: Save; onClose: () => void }) {
  const [form, setForm] = useState({ code: '', nameLo: '', nameEn: '', nameTh: '', isRemote: false, sortOrder: '0' })
  const { busy, error, setError, run } = useDialogSave(save, onClose)
  useEffect(() => {
    if (!open) return
    setForm(zone ? { code: zone.code, nameLo: zone.nameLo, nameEn: zone.nameEn, nameTh: zone.nameTh ?? '', isRemote: zone.isRemote, sortOrder: String(zone.sortOrder) } : { code: '', nameLo: '', nameEn: '', nameTh: '', isRemote: false, sortOrder: '0' })
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, zone])
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!zone && !SHIPPING_CODE.test(form.code)) return setError(T.problemCode)
    const fields = { nameLo: form.nameLo.trim(), nameEn: form.nameEn.trim(), nameTh: form.nameTh.trim(), isRemote: form.isRemote, sortOrder: Number(form.sortOrder) || 0 }
    void run(() => (zone ? authApi.patch(`/admin/shipping/zones/${zone.id}`, { version: zone.version, ...fields }, 'staff') : authApi.post('/admin/shipping/zones', { code: form.code, ...fields }, 'staff')))
  }
  return (
    <Modal open={open} onClose={onClose} title={zone ? T.editItem : T.addZone} maxWidth={480}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <ErrorText message={error} />
        <Field id="zone-code" label={T.colCode}>
          <input id="zone-code" value={form.code} disabled={Boolean(zone)} required maxLength={32} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} className={inputClass} style={inputStyle} placeholder="VTE-CITY" data-i18n-skip />
        </Field>
        <Field id="zone-name-lo" label={T.nameLo}><TextInput id="zone-name-lo" value={form.nameLo} required skip onChange={nameLo => setForm({ ...form, nameLo })} /></Field>
        <Field id="zone-name-en" label={T.nameEn}><TextInput id="zone-name-en" value={form.nameEn} required skip onChange={nameEn => setForm({ ...form, nameEn })} /></Field>
        <Field id="zone-name-th" label={T.nameTh}><TextInput id="zone-name-th" value={form.nameTh} skip onChange={nameTh => setForm({ ...form, nameTh })} /></Field>
        <Check id="zone-remote" label={T.remoteArea} checked={form.isRemote} onChange={isRemote => setForm({ ...form, isRemote })} />
        <Field id="zone-sort" label={T.sortOrder}><TextInput id="zone-sort" value={form.sortOrder} inputMode="numeric" maxLength={7} skip onChange={sortOrder => setForm({ ...form, sortOrder: sortOrder.replace(/\D/g, '') })} /></Field>
        <SubmitButton busy={busy} label={T.saveChanges} />
      </form>
    </Modal>
  )
}

function AreasDialog({ zone, zones, save, onClose }: { zone: ShippingZoneRow | null; zones: ShippingZoneRow[]; save: Save; onClose: () => void }) {
  const provinces = useProvinces()
  const [choices, setChoices] = useState<(AreaChoice & { label: string })[]>([])
  const [provinceCode, setProvinceCode] = useState('')
  const [districtCode, setDistrictCode] = useState('')
  const districts = useDistricts(provinceCode)
  const { busy, error, setError, run } = useDialogSave(save, onClose)
  useEffect(() => {
    if (!zone) return
    setChoices(zone.areas.map(area => ({ provinceCode: area.province.code, districtCode: area.district?.code ?? null, label: area.district ? `${placeName(area.province)} › ${placeName(area.district)}` : `${placeName(area.province)} · ${T.wholeProvince}` })))
    setProvinceCode('')
    setDistrictCode('')
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone])
  if (!zone) return null
  const province = provinces.find(item => item.code === provinceCode)
  const district = districts.find(item => item.code === districtCode)
  const candidate: AreaChoice | null = province ? { provinceCode: province.code, districtCode: district?.code ?? null } : null
  const owner = candidate ? areaOwner(zones, candidate, zone.id) : null
  const duplicate = candidate ? choices.some(choice => areaKey(choice) === areaKey(candidate)) : false
  const add = () => {
    if (!candidate || !province || owner || duplicate) return
    setChoices([...choices, { ...candidate, label: district ? `${placeName(province)} › ${placeName(district)}` : `${placeName(province)} · ${T.wholeProvince}` }])
    setDistrictCode('')
  }
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    void run(() => authApi.put(`/admin/shipping/zones/${zone.id}/areas`, { version: zone.version, areas: choices.map(({ provinceCode: p, districtCode: d }) => ({ provinceCode: p, districtCode: d })) }, 'staff'))
  }
  return (
    <Modal open onClose={onClose} title={T.editAreas} maxWidth={560}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="font-ui text-[12px]" style={muted}>{T.areaHint}</p>
        <ErrorText message={error} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Field id="area-province" label={T.province}>
            <select id="area-province" value={provinceCode} onChange={e => { setProvinceCode(e.target.value); setDistrictCode('') }} className={inputClass} style={inputStyle}>
              <option value="">—</option>
              {provinces.map(item => <option key={item.code} value={item.code} data-i18n-skip>{placeName(item)}</option>)}
            </select>
          </Field>
          <Field id="area-district" label={T.district}>
            <select id="area-district" value={districtCode} disabled={!provinceCode} onChange={e => setDistrictCode(e.target.value)} className={inputClass} style={inputStyle}>
              <option value="">{T.wholeProvince}</option>
              {districts.map(item => <option key={item.code} value={item.code} data-i18n-skip>{placeName(item)}</option>)}
            </select>
          </Field>
        </div>
        {owner && <p className="font-ui text-[12px]" style={{ color: '#b45309' }}>{T.inOtherZone} <Code>{owner}</Code></p>}
        <button type="button" onClick={add} disabled={!candidate || Boolean(owner) || duplicate} className={`${smallButton} self-start disabled:opacity-50`} style={outline}>{T.addArea}</button>
        <ul className="flex flex-col gap-1">
          {choices.length === 0 && <li className="font-ui text-[12px]" style={muted}>{T.noAreas}</li>}
          {choices.map(choice => (
            <li key={areaKey(choice)} className="flex items-center justify-between gap-2 rounded-md px-3 py-1.5" style={{ background: 'var(--nb-surface)' }}>
              <span className="font-ui text-[12px]" style={{ color: NAVY }} data-i18n-skip>{choice.label}</span>
              <button type="button" onClick={() => setChoices(choices.filter(item => areaKey(item) !== areaKey(choice)))} className={smallButton} style={outline}>{T.removeArea}</button>
            </li>
          ))}
        </ul>
        <SubmitButton busy={busy} label={T.saveChanges} />
      </form>
    </Modal>
  )
}

function RateDialog({ zone, rate, carriers, save, onClose }: { zone: ShippingZoneRow | null; rate: ShippingRateRow | null; carriers: CarrierRow[]; save: Save; onClose: () => void }) {
  const [form, setForm] = useState<RateForm>(emptyRateForm())
  const { busy, error, setError, run } = useDialogSave(save, onClose)
  useEffect(() => {
    if (!zone) return
    setForm(rate ? rateFormFrom(rate) : emptyRateForm())
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone, rate])
  if (!zone) return null
  const set = (patch: Partial<RateForm>) => setForm({ ...form, ...patch })
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const result = rateBody(form)
    if ('problem' in result) return setError(T[result.problem])
    void run(() =>
      rate
        ? authApi.patch(`/admin/shipping/rates/${rate.id}`, { version: rate.version, ...result.body }, 'staff')
        : authApi.post('/admin/shipping/rates', { zoneId: zone.id, method: form.method, carrierId: form.method === 'CARRIER_BRANCH' && form.carrierId ? form.carrierId : null, ...result.body }, 'staff'),
    )
  }
  return (
    <Modal open onClose={onClose} title={rate ? T.editItem : T.addRate} maxWidth={520}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <ErrorText message={error} />
        <Field id="rate-method" label={T.method}>
          <select id="rate-method" value={form.method} disabled={Boolean(rate)} onChange={e => set({ method: e.target.value as RateForm['method'], carrierId: '' })} className={inputClass} style={inputStyle}>
            <option value="DELIVERY">{METHOD_LABELS.DELIVERY}</option>
            <option value="CARRIER_BRANCH">{METHOD_LABELS.CARRIER_BRANCH}</option>
          </select>
        </Field>
        {form.method === 'CARRIER_BRANCH' && (
          <Field id="rate-carrier" label={T.carrier} hint={T.carrierRateHint}>
            <select id="rate-carrier" value={form.carrierId} disabled={Boolean(rate)} onChange={e => set({ carrierId: e.target.value })} className={inputClass} style={inputStyle}>
              <option value="">{T.allCarriers}</option>
              {carriers.map(item => <option key={item.id} value={item.id} data-i18n-skip>{item.name}</option>)}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field id="rate-wmin" label={T.weightFrom}><TextInput id="rate-wmin" value={form.weightFromKg} inputMode="decimal" maxLength={12} skip onChange={weightFromKg => set({ weightFromKg })} /></Field>
          <Field id="rate-wmax" label={T.weightTo}><TextInput id="rate-wmax" value={form.weightToKg} inputMode="decimal" maxLength={12} skip onChange={weightToKg => set({ weightToKg })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field id="rate-fee" label={T.fee}><TextInput id="rate-fee" value={form.fee} required inputMode="decimal" maxLength={20} skip onChange={fee => set({ fee })} /></Field>
          <Field id="rate-currency" label={T.currency}>
            <select id="rate-currency" value={form.currency} onChange={e => set({ currency: e.target.value as ShippingCurrency })} className={inputClass} style={inputStyle} data-i18n-skip>
              {SHIPPING_CURRENCIES.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </Field>
        </div>
        <Field id="rate-free" label={T.freeFrom}><TextInput id="rate-free" value={form.freeFrom} inputMode="decimal" maxLength={20} skip onChange={freeFrom => set({ freeFrom })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field id="rate-from" label={T.validFrom}><input id="rate-from" type="datetime-local" value={form.validFrom} onChange={e => set({ validFrom: e.target.value })} className={inputClass} style={inputStyle} /></Field>
          <Field id="rate-to" label={T.validTo}><input id="rate-to" type="datetime-local" value={form.validTo} onChange={e => set({ validTo: e.target.value })} className={inputClass} style={inputStyle} /></Field>
        </div>
        <SubmitButton busy={busy} label={T.saveChanges} />
      </form>
    </Modal>
  )
}

const weightText = (rate: ShippingRateRow) => `${gramsToKg(rate.minWeightGrams)}–${rate.maxWeightGrams === null ? '∞' : gramsToKg(rate.maxWeightGrams)} kg`
const dateText = (iso: string) => new Date(iso).toLocaleDateString()

function ZonesTab({ data, save }: { data: AdminShippingData; save: Save }) {
  const [zoneDialog, setZoneDialog] = useState<{ zone: ShippingZoneRow | null } | null>(null)
  const [areasZone, setAreasZone] = useState<ShippingZoneRow | null>(null)
  const [rateDialog, setRateDialog] = useState<{ zone: ShippingZoneRow; rate: ShippingRateRow | null } | null>(null)
  const patchZone = (zone: ShippingZoneRow, change: Record<string, unknown>) => save(() => authApi.patch(`/admin/shipping/zones/${zone.id}`, { version: zone.version, ...change }, 'staff'))
  const patchRate = (rate: ShippingRateRow, change: Record<string, unknown>) => save(() => authApi.patch(`/admin/shipping/rates/${rate.id}`, { version: rate.version, ...change }, 'staff'))
  const activeCarriers = data.carriers.filter(item => item.active)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-700 text-[16px]" style={{ color: NAVY }}>{T.zones}</h3>
        <button type="button" onClick={() => setZoneDialog({ zone: null })} className="rounded-md font-ui text-[12px] font-600 px-3 py-2 text-white" style={{ background: BLUE }}>{T.addZone}</button>
      </div>
      {data.zones.length === 0 && <p className="font-ui text-[13px]" style={muted}>{T.noZones}</p>}
      {data.zones.map(zone => (
        <section key={zone.id} className="rounded-lg p-4 flex flex-col gap-3" style={{ border: '1px solid var(--nb-border)', background: '#fff', opacity: zone.active ? 1 : 0.7 }}>
          <div className="flex flex-wrap items-center gap-2">
            <Code>{zone.code}</Code>
            <span className="font-ui text-[14px] font-600" style={{ color: NAVY }} data-i18n-skip>{zone.nameLo} · {zone.nameEn}</span>
            {zone.isRemote && <span className="rounded-sm font-ui text-[10px] font-700 px-1.5 py-0.5" style={{ background: '#fef3c7', color: '#92400e' }}>{T.remoteArea}</span>}
            <StateBadge active={zone.active} />
            <span className="flex-1" />
            <button type="button" onClick={() => setZoneDialog({ zone })} className={smallButton} style={outline}>{T.editItem}</button>
            <button type="button" onClick={() => void patchZone(zone, { active: !zone.active })} className={smallButton} style={outline}>{zone.active ? T.switchOff : T.switchOn}</button>
          </div>
          <div className="flex flex-wrap gap-4">
            <Check id={`zone-${zone.id}-delivery`} label={T.deliveryOn} checked={zone.deliveryEnabled} onChange={deliveryEnabled => void patchZone(zone, { deliveryEnabled })} />
            <Check id={`zone-${zone.id}-carrier`} label={T.carrierOn} checked={zone.carrierEnabled} onChange={carrierEnabled => void patchZone(zone, { carrierEnabled })} />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={labelClass} style={{ color: NAVY }}>{T.areas}</span>
              <button type="button" onClick={() => setAreasZone(zone)} className={smallButton} style={outline}>{T.editAreas}</button>
            </div>
            {zone.areas.length === 0 ? (
              <p className="font-ui text-[12px]" style={muted}>{T.noAreas}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {zone.areas.map(area => (
                  <span key={`${area.province.code}/${area.district?.code ?? '*'}`} className="rounded-sm font-ui text-[11px] px-2 py-0.5" style={{ background: 'var(--nb-surface)', color: NAVY }}>
                    <span data-i18n-skip>{area.province.nameLo}</span>
                    {area.district ? <span data-i18n-skip> › {area.district.nameLo}</span> : <> · {T.wholeProvince}</>}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={labelClass} style={{ color: NAVY }}>{T.rates}</span>
              <button type="button" onClick={() => setRateDialog({ zone, rate: null })} className={smallButton} style={outline}>{T.addRate}</button>
            </div>
            {zone.rates.length === 0 ? (
              <p className="font-ui text-[12px]" style={muted}>{T.noRates}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full font-ui text-[12px]">
                  <thead>
                    <tr className="text-left" style={muted}>
                      <th className="py-1 pr-3">{T.method}</th>
                      <th className="py-1 pr-3">{T.carrier}</th>
                      <th className="py-1 pr-3">{T.weight}</th>
                      <th className="py-1 pr-3">{T.fee}</th>
                      <th className="py-1 pr-3">{T.freeFrom}</th>
                      <th className="py-1 pr-3">{T.validity}</th>
                      <th className="py-1 pr-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {zone.rates.map(rate => (
                      <tr key={rate.id} style={{ borderTop: '1px solid var(--nb-border)', color: NAVY, opacity: rate.active ? 1 : 0.55 }}>
                        <td className="py-1.5 pr-3">{METHOD_LABELS[rate.method]}</td>
                        <td className="py-1.5 pr-3">{rate.method === 'DELIVERY' ? '—' : rate.carrier ? <span data-i18n-skip>{rate.carrier.name}</span> : T.allCarriers}</td>
                        <td className="py-1.5 pr-3" data-i18n-skip>{weightText(rate)}</td>
                        <td className="py-1.5 pr-3 font-600" data-i18n-skip>{formatFee(rate.feeMinor, rate.currency)}</td>
                        <td className="py-1.5 pr-3" data-i18n-skip>{rate.freeFromMinor === null ? '—' : formatFee(rate.freeFromMinor, rate.currency)}</td>
                        <td className="py-1.5 pr-3"><span data-i18n-skip>{dateText(rate.validFrom)} – {rate.validTo ? dateText(rate.validTo) : '∞'}</span></td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">
                          <StateBadge active={rate.active} />{' '}
                          <button type="button" onClick={() => setRateDialog({ zone, rate })} className={smallButton} style={outline}>{T.editItem}</button>{' '}
                          <button type="button" onClick={() => void patchRate(rate, { active: !rate.active })} className={smallButton} style={outline}>{rate.active ? T.switchOff : T.switchOn}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ))}
      <ZoneDialog open={zoneDialog !== null} zone={zoneDialog?.zone ?? null} save={save} onClose={() => setZoneDialog(null)} />
      <AreasDialog zone={areasZone} zones={data.zones} save={save} onClose={() => setAreasZone(null)} />
      <RateDialog zone={rateDialog?.zone ?? null} rate={rateDialog?.rate ?? null} carriers={activeCarriers} save={save} onClose={() => setRateDialog(null)} />
    </div>
  )
}

// ---- pickup points -----------------------------------------------------------------------------------------------------

const emptyPickup = { code: '', nameLo: '', nameEn: '', nameTh: '', addressLo: '', addressEn: '', provinceCode: '', districtCode: '', phone: '', openingHours: '', mapUrl: '', sortOrder: '0' }

function PickupDialog({ point, open, save, onClose }: { point: PickupPointRow | null; open: boolean; save: Save; onClose: () => void }) {
  const [form, setForm] = useState(emptyPickup)
  const provinces = useProvinces()
  const districts = useDistricts(form.provinceCode)
  const { busy, error, setError, run } = useDialogSave(save, onClose)
  useEffect(() => {
    if (!open) return
    setForm(
      point
        ? { code: point.code, nameLo: point.nameLo, nameEn: point.nameEn, nameTh: point.nameTh ?? '', addressLo: point.addressLo, addressEn: point.addressEn ?? '', provinceCode: point.province.code, districtCode: point.district.code, phone: point.phone ?? '', openingHours: point.openingHours ?? '', mapUrl: point.mapUrl ?? '', sortOrder: String(point.sortOrder) }
        : emptyPickup,
    )
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, point])
  const set = (patch: Partial<typeof emptyPickup>) => setForm({ ...form, ...patch })
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!point && !SHIPPING_CODE.test(form.code)) return setError(T.problemCode)
    if (!form.provinceCode || !form.districtCode) return setError(T.problemRequired)
    const { code, sortOrder, ...rest } = form
    const fields = { ...Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, value.trim()])), sortOrder: Number(sortOrder) || 0 }
    void run(() => (point ? authApi.patch(`/admin/shipping/pickup-points/${point.id}`, { version: point.version, ...fields }, 'staff') : authApi.post('/admin/shipping/pickup-points', { code, ...fields }, 'staff')))
  }
  return (
    <Modal open={open} onClose={onClose} title={point ? T.editItem : T.addPickup} maxWidth={560}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <ErrorText message={error} />
        <Field id="pickup-code" label={T.colCode}>
          <input id="pickup-code" value={form.code} disabled={Boolean(point)} required maxLength={32} onChange={e => set({ code: e.target.value.toUpperCase() })} className={inputClass} style={inputStyle} placeholder="VTE-HQ" data-i18n-skip />
        </Field>
        <Field id="pickup-name-lo" label={T.nameLo}><TextInput id="pickup-name-lo" value={form.nameLo} required skip onChange={nameLo => set({ nameLo })} /></Field>
        <Field id="pickup-name-en" label={T.nameEn}><TextInput id="pickup-name-en" value={form.nameEn} required skip onChange={nameEn => set({ nameEn })} /></Field>
        <Field id="pickup-name-th" label={T.nameTh}><TextInput id="pickup-name-th" value={form.nameTh} skip onChange={nameTh => set({ nameTh })} /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Field id="pickup-province" label={T.province}>
            <select id="pickup-province" value={form.provinceCode} required onChange={e => set({ provinceCode: e.target.value, districtCode: '' })} className={inputClass} style={inputStyle}>
              <option value="">—</option>
              {provinces.map(item => <option key={item.code} value={item.code} data-i18n-skip>{placeName(item)}</option>)}
            </select>
          </Field>
          <Field id="pickup-district" label={T.district}>
            <select id="pickup-district" value={form.districtCode} required disabled={!form.provinceCode} onChange={e => set({ districtCode: e.target.value })} className={inputClass} style={inputStyle}>
              <option value="">—</option>
              {districts.map(item => <option key={item.code} value={item.code} data-i18n-skip>{placeName(item)}</option>)}
            </select>
          </Field>
        </div>
        <Field id="pickup-address-lo" label={T.addressLo}><TextInput id="pickup-address-lo" value={form.addressLo} required maxLength={300} skip onChange={addressLo => set({ addressLo })} /></Field>
        <Field id="pickup-address-en" label={T.addressEn}><TextInput id="pickup-address-en" value={form.addressEn} maxLength={300} skip onChange={addressEn => set({ addressEn })} /></Field>
        <Field id="pickup-phone" label={T.phone}><TextInput id="pickup-phone" value={form.phone} maxLength={50} skip onChange={phone => set({ phone })} /></Field>
        <Field id="pickup-hours" label={T.openingHours}><TextInput id="pickup-hours" value={form.openingHours} maxLength={200} skip onChange={openingHours => set({ openingHours })} /></Field>
        <Field id="pickup-map" label={T.mapUrl}><TextInput id="pickup-map" value={form.mapUrl} maxLength={500} skip placeholder="https://" onChange={mapUrl => set({ mapUrl })} /></Field>
        <Field id="pickup-sort" label={T.sortOrder}><TextInput id="pickup-sort" value={form.sortOrder} inputMode="numeric" maxLength={7} skip onChange={sortOrder => set({ sortOrder: sortOrder.replace(/\D/g, '') })} /></Field>
        <SubmitButton busy={busy} label={T.saveChanges} />
      </form>
    </Modal>
  )
}

function PickupTab({ data, save }: { data: AdminShippingData; save: Save }) {
  const [dialog, setDialog] = useState<{ point: PickupPointRow | null } | null>(null)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-700 text-[16px]" style={{ color: NAVY }}>{T.pickupPoints}</h3>
        <button type="button" onClick={() => setDialog({ point: null })} className="rounded-md font-ui text-[12px] font-600 px-3 py-2 text-white" style={{ background: BLUE }}>{T.addPickup}</button>
      </div>
      {data.pickupPoints.length === 0 && <p className="font-ui text-[13px]" style={muted}>{T.noPickup}</p>}
      {data.pickupPoints.map(point => (
        <div key={point.id} className="rounded-lg p-3 flex flex-wrap items-start gap-3" style={{ border: '1px solid var(--nb-border)', background: '#fff', opacity: point.active ? 1 : 0.7 }}>
          <div className="flex-1 min-w-[220px] font-ui text-[12px]" style={{ color: NAVY }}>
            <div className="flex items-center gap-2 mb-1"><Code>{point.code}</Code><span className="text-[13px] font-600" data-i18n-skip>{point.nameLo} · {point.nameEn}</span><StateBadge active={point.active} /></div>
            <div data-i18n-skip>{point.addressLo} — {point.district.nameLo}, {point.province.nameLo}</div>
            {(point.phone || point.openingHours) && <div style={muted} data-i18n-skip>{[point.phone, point.openingHours].filter(Boolean).join(' · ')}</div>}
          </div>
          <button type="button" onClick={() => setDialog({ point })} className={smallButton} style={outline}>{T.editItem}</button>
          <button type="button" onClick={() => void save(() => authApi.patch(`/admin/shipping/pickup-points/${point.id}`, { version: point.version, active: !point.active }, 'staff'))} className={smallButton} style={outline}>{point.active ? T.switchOff : T.switchOn}</button>
        </div>
      ))}
      <PickupDialog open={dialog !== null} point={dialog?.point ?? null} save={save} onClose={() => setDialog(null)} />
    </div>
  )
}

// ---- carriers ----------------------------------------------------------------------------------------------------------

const emptyCarrier = { code: '', name: '', phone: '', websiteUrl: '', trackingUrlTemplate: '', feeCollectedAtBranch: false, sortOrder: '0' }

function CarrierDialog({ carrier, open, save, onClose }: { carrier: CarrierRow | null; open: boolean; save: Save; onClose: () => void }) {
  const [form, setForm] = useState(emptyCarrier)
  const { busy, error, setError, run } = useDialogSave(save, onClose)
  useEffect(() => {
    if (!open) return
    setForm(
      carrier
        ? { code: carrier.code, name: carrier.name, phone: carrier.phone ?? '', websiteUrl: carrier.websiteUrl ?? '', trackingUrlTemplate: carrier.trackingUrlTemplate ?? '', feeCollectedAtBranch: carrier.feeCollectedAtBranch, sortOrder: String(carrier.sortOrder) }
        : emptyCarrier,
    )
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, carrier])
  const set = (patch: Partial<typeof emptyCarrier>) => setForm({ ...form, ...patch })
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!carrier && !SHIPPING_CODE.test(form.code)) return setError(T.problemCode)
    const fields = { name: form.name.trim(), phone: form.phone.trim(), websiteUrl: form.websiteUrl.trim(), trackingUrlTemplate: form.trackingUrlTemplate.trim(), feeCollectedAtBranch: form.feeCollectedAtBranch, sortOrder: Number(form.sortOrder) || 0 }
    void run(() => (carrier ? authApi.patch(`/admin/shipping/carriers/${carrier.id}`, { version: carrier.version, ...fields }, 'staff') : authApi.post('/admin/shipping/carriers', { code: form.code, ...fields }, 'staff')))
  }
  return (
    <Modal open={open} onClose={onClose} title={carrier ? T.editItem : T.addCarrier} maxWidth={520}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <ErrorText message={error} />
        <Field id="carrier-code" label={T.colCode}>
          <input id="carrier-code" value={form.code} disabled={Boolean(carrier)} required maxLength={32} onChange={e => set({ code: e.target.value.toUpperCase() })} className={inputClass} style={inputStyle} placeholder="CARRIER-1" data-i18n-skip />
        </Field>
        <Field id="carrier-name" label={T.carrierName}><TextInput id="carrier-name" value={form.name} required skip onChange={name => set({ name })} /></Field>
        <Field id="carrier-phone" label={T.phone}><TextInput id="carrier-phone" value={form.phone} maxLength={50} skip onChange={phone => set({ phone })} /></Field>
        <Field id="carrier-web" label={T.websiteUrl}><TextInput id="carrier-web" value={form.websiteUrl} maxLength={500} skip placeholder="https://" onChange={websiteUrl => set({ websiteUrl })} /></Field>
        <Field id="carrier-track" label={T.trackingUrl} hint={T.trackingHint}><TextInput id="carrier-track" value={form.trackingUrlTemplate} maxLength={500} skip placeholder="https://" onChange={trackingUrlTemplate => set({ trackingUrlTemplate })} /></Field>
        <Check id="carrier-branch-fee" label={T.feeAtBranch} checked={form.feeCollectedAtBranch} onChange={feeCollectedAtBranch => set({ feeCollectedAtBranch })} />
        <Field id="carrier-sort" label={T.sortOrder}><TextInput id="carrier-sort" value={form.sortOrder} inputMode="numeric" maxLength={7} skip onChange={sortOrder => set({ sortOrder: sortOrder.replace(/\D/g, '') })} /></Field>
        <SubmitButton busy={busy} label={T.saveChanges} />
      </form>
    </Modal>
  )
}

function CarriersTab({ data, save }: { data: AdminShippingData; save: Save }) {
  const [dialog, setDialog] = useState<{ carrier: CarrierRow | null } | null>(null)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-700 text-[16px]" style={{ color: NAVY }}>{T.carriers}</h3>
        <button type="button" onClick={() => setDialog({ carrier: null })} className="rounded-md font-ui text-[12px] font-600 px-3 py-2 text-white" style={{ background: BLUE }}>{T.addCarrier}</button>
      </div>
      {data.carriers.length === 0 && <p className="font-ui text-[13px]" style={muted}>{T.noCarriers}</p>}
      {data.carriers.map(carrier => (
        <div key={carrier.id} className="rounded-lg p-3 flex flex-wrap items-center gap-3" style={{ border: '1px solid var(--nb-border)', background: '#fff', opacity: carrier.active ? 1 : 0.7 }}>
          <div className="flex-1 min-w-[220px] font-ui text-[12px]" style={{ color: NAVY }}>
            <div className="flex items-center gap-2"><Code>{carrier.code}</Code><span className="text-[13px] font-600" data-i18n-skip>{carrier.name}</span><StateBadge active={carrier.active} /></div>
            {carrier.feeCollectedAtBranch && <div style={muted}>{T.feeAtBranch}</div>}
            {carrier.trackingUrlTemplate && <div style={muted} className="break-all" data-i18n-skip>{carrier.trackingUrlTemplate}</div>}
          </div>
          <button type="button" onClick={() => setDialog({ carrier })} className={smallButton} style={outline}>{T.editItem}</button>
          <button type="button" onClick={() => void save(() => authApi.patch(`/admin/shipping/carriers/${carrier.id}`, { version: carrier.version, active: !carrier.active }, 'staff'))} className={smallButton} style={outline}>{carrier.active ? T.switchOff : T.switchOn}</button>
        </div>
      ))}
      <CarrierDialog open={dialog !== null} carrier={dialog?.carrier ?? null} save={save} onClose={() => setDialog(null)} />
    </div>
  )
}

// ---- settings ----------------------------------------------------------------------------------------------------------

function SettingsTab({ data, save }: { data: AdminShippingData; save: Save }) {
  const settings = data.settings
  const [maxKg, setMaxKg] = useState('')
  const [pickupEnabled, setPickupEnabled] = useState(true)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!settings) return
    setMaxKg(gramsToKg(settings.maxStandardWeightGrams))
    setPickupEnabled(settings.pickupEnabled)
  }, [settings])
  if (!settings) return null
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const grams = kgToGrams(maxKg)
    if (grams === undefined || grams === 0) return setProblem(T.problemWeight)
    setProblem('')
    void save(() => authApi.patch('/admin/shipping/settings', { version: settings.version, maxStandardWeightGrams: grams, pickupEnabled }, 'staff'))
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-[520px]">
      <ErrorText message={problem} />
      <Field id="settings-max" label={T.maxWeight} hint={T.maxWeightHint}><TextInput id="settings-max" value={maxKg} inputMode="decimal" maxLength={12} skip onChange={setMaxKg} /></Field>
      <Check id="settings-pickup" label={T.pickupEnabled} checked={pickupEnabled} onChange={setPickupEnabled} />
      <button type="submit" className="self-start rounded-md font-ui text-[13px] font-600 px-4 py-2 text-white" style={{ background: BLUE }}>{T.saveChanges}</button>
    </form>
  )
}

// ---- customer preview --------------------------------------------------------------------------------------------------

function PreviewTab() {
  const provinces = useProvinces()
  const [input, setInput] = useState({ provinceCode: '', districtCode: '', weightKg: '', quoteRequired: false, total: '', currency: 'LAK' as ShippingCurrency })
  const districts = useDistricts(input.provinceCode)
  const [result, setResult] = useState<PreviewResult | null>(null)
  const [error, setError] = useState('')
  const show = async (event: React.FormEvent) => {
    event.preventDefault()
    const query = previewQuery(input)
    if (!query) return setError(input.provinceCode ? T.problemAmount : T.problemRequired)
    setError('')
    try {
      setResult(await authApi.get<PreviewResult>(`/shipping/options?${query}`))
    } catch (err) {
      setError(errorText(err))
    }
  }
  return (
    <div className="flex flex-col gap-4 max-w-[640px]">
      <p className="font-ui text-[12px]" style={muted}>{T.previewHint}</p>
      <form onSubmit={show} className="flex flex-col gap-3">
        <ErrorText message={error} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Field id="preview-province" label={T.province}>
            <select id="preview-province" value={input.provinceCode} onChange={e => setInput({ ...input, provinceCode: e.target.value, districtCode: '' })} className={inputClass} style={inputStyle}>
              <option value="">—</option>
              {provinces.map(item => <option key={item.code} value={item.code} data-i18n-skip>{placeName(item)}</option>)}
            </select>
          </Field>
          <Field id="preview-district" label={T.district}>
            <select id="preview-district" value={input.districtCode} disabled={!input.provinceCode} onChange={e => setInput({ ...input, districtCode: e.target.value })} className={inputClass} style={inputStyle}>
              <option value="">—</option>
              {districts.map(item => <option key={item.code} value={item.code} data-i18n-skip>{placeName(item)}</option>)}
            </select>
          </Field>
        </div>
        <Field id="preview-weight" label={T.cartWeight}><TextInput id="preview-weight" value={input.weightKg} inputMode="decimal" maxLength={12} skip onChange={weightKg => setInput({ ...input, weightKg })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field id="preview-total" label={T.orderTotal}><TextInput id="preview-total" value={input.total} inputMode="decimal" maxLength={20} skip onChange={total => setInput({ ...input, total })} /></Field>
          <Field id="preview-currency" label={T.currency}>
            <select id="preview-currency" value={input.currency} onChange={e => setInput({ ...input, currency: e.target.value as ShippingCurrency })} className={inputClass} style={inputStyle} data-i18n-skip>
              {SHIPPING_CURRENCIES.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </Field>
        </div>
        <Check id="preview-quote" label={T.quoteRequired} checked={input.quoteRequired} onChange={quoteRequired => setInput({ ...input, quoteRequired })} />
        <button type="submit" className="self-start rounded-md font-ui text-[13px] font-600 px-4 py-2 text-white" style={{ background: BLUE }}>{T.showOptions}</button>
      </form>
      {result && (
        <div className="rounded-lg p-4 flex flex-col gap-2" style={{ border: '1px solid var(--nb-border)', background: '#fff' }}>
          <div className="font-ui text-[12px]" style={{ color: NAVY }}>
            {T.zoneOfAddress}: {result.zone ? <><Code>{result.zone.code}</Code> <span data-i18n-skip>{result.zone.nameLo}</span>{result.zone.isRemote && <> · {T.remoteArea}</>}</> : T.noZone}
          </div>
          {result.options.length === 0 && <p className="font-ui text-[12px]" style={muted}>{T.noOptions}</p>}
          <ul className="flex flex-col gap-1.5">
            {result.options.map((option, index) => (
              <li key={index} className="rounded-md px-3 py-2 font-ui text-[12px]" style={{ background: 'var(--nb-surface)', color: NAVY }}>
                <span className="font-600">{METHOD_LABELS[option.method]}</span>
                {option.carrier && <> · <span data-i18n-skip>{option.carrier.name}</span></>}
                {' — '}
                {option.status === 'priced' && option.fee ? <span className="font-600" data-i18n-skip>{formatFee(option.fee.minor, option.fee.currency)}</span> : OPTION_STATUS_LABELS[option.status]}
                {option.feeCollectedAtBranch && <> · {T.payAtBranch}</>}
                {option.rfqSuggested && <> · {T.rfqSuggested}</>}
                {option.pickupPoints && <div style={muted} data-i18n-skip>{option.pickupPoints.map(point => point.nameLo).join(', ')}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// ---- panel -------------------------------------------------------------------------------------------------------------

const TABS: { id: Tab; label: string }[] = [
  { id: 'zones', label: T.tabZones },
  { id: 'pickup', label: T.tabPickup },
  { id: 'carriers', label: T.tabCarriers },
  { id: 'settings', label: T.tabSettings },
  { id: 'preview', label: T.tabPreview },
]

export default function ApiShippingPanel() {
  const [tab, setTab] = useState<Tab>('zones')
  const [data, setData] = useState<AdminShippingData | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      setData(await authApi.get<AdminShippingData>('/admin/shipping'))
    } catch (err) {
      setError(describeError(err))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  /** Runs a change, then reloads. A version conflict also reloads so the Admin sees the newer data. */
  const save: Save = useCallback(
    async work => {
      setError('')
      setNotice('')
      try {
        await work()
        await load()
        setNotice(T.saved)
        return true
      } catch (err) {
        setError(errorText(err))
        if (err instanceof ApiRequestError && err.code === 'version_conflict') await load()
        return false
      }
    },
    [load],
  )

  const counts = useMemo(() => (data ? { zones: data.zones.length, pickup: data.pickupPoints.length, carriers: data.carriers.length } : null), [data])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display font-700 text-[22px]" style={{ color: NAVY }}>{T.title}</h2>
        <span className="flex-1" />
        <button type="button" onClick={() => void load()} className={smallButton} style={outline}>{T.reload}</button>
      </div>
      <p className="font-ui text-[13px]" style={muted}>{T.intro}</p>
      <div role="tablist" className="flex flex-wrap gap-1.5">
        {TABS.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className="rounded-md font-ui text-[12px] font-600 px-3 py-1.5"
            style={tab === item.id ? { background: BLUE, color: '#fff' } : outline}
          >
            {item.label}
            {counts && item.id in counts && <span data-i18n-skip> ({counts[item.id as keyof typeof counts]})</span>}
          </button>
        ))}
      </div>
      <ErrorText message={error} />
      <Notice message={notice} />
      {!data ? (
        !error && <p className="font-ui text-[13px]" style={muted}>{T.loading}</p>
      ) : (
        <>
          {tab === 'zones' && <ZonesTab data={data} save={save} />}
          {tab === 'pickup' && <PickupTab data={data} save={save} />}
          {tab === 'carriers' && <CarriersTab data={data} save={save} />}
          {tab === 'settings' && <SettingsTab data={data} save={save} />}
          {tab === 'preview' && <PreviewTab />}
        </>
      )}
    </div>
  )
}
