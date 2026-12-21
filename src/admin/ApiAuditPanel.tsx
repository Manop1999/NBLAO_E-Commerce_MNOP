/*
 * Admin Portal → Audit log in API mode (P1-04): read the audit log with filters (period, category, action, outcome,
 * performed by, subject) and "Load more" paging; Super Admins export the filtered period as CSV.
 *
 * The server (server/src/auth/adminAudit.ts) decides every row and every name: Managers read operational events of
 * their team, Accountants money events, Admins everything except events by or about Super Admin/Admin accounts
 * (money events stay, with the actor shown only as a role). The export needs a fresh 2FA and is itself audited.
 * Controls are hidden here only for convenience (auditRules.ts).
 */
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { ApiRequestError, authApi, describeError } from '../auth/apiClient'
import { ConfirmModal } from '../components/Modal'
import {
  actorLabel,
  canExportAudit,
  canPickStaffActor,
  categoriesFor,
  defaultFilter,
  exportRangeOk,
  fileNameFrom,
  filterToQuery,
  shortId,
  type AuditFilter,
  type AuditItem,
} from './auditRules'
import { AUDIT_TEXTS as T, CATEGORY_LABELS, OUTCOME_LABELS } from './auditTexts'
import { BLUE, ErrorText, inputStyle, NAVY, Notice, RoleName, StepUpDialog } from './shared'
import { canManageTeams, type StaffRow, type StaffViewer } from './staffRules'

const PAGE_SIZE = 50
const outlineButton = { border: '1px solid var(--nb-border)', color: '#475569', background: '#fff' }
const selectClass = 'rounded-md font-ui text-[12px] px-2.5 py-1.5'

const OUTCOME_COLORS: Record<string, { background: string; color: string }> = {
  success: { background: '#ecfdf5', color: '#047857' },
  failure: { background: '#fff7ed', color: '#c2410c' },
  denied: { background: '#fef2f2', color: '#b91c1c' },
}

function Badge({ text, colors, skip }: { text: string; colors: { background: string; color: string }; skip?: boolean }) {
  return (
    <span className="inline-block rounded-sm font-ui text-[10px] font-700 uppercase tracking-wider px-1.5 py-0.5" style={colors} {...(skip ? { 'data-i18n-skip': true } : {})}>
      {text}
    </span>
  )
}

function ActorCell({ item, onFilter }: { item: AuditItem; onFilter: (actorId: string) => void }) {
  const label = actorLabel(item)
  if (label.kind === 'system') return <span>{T.system}</span>
  if (label.kind === 'unknown') return <span style={{ color: '#94a3b8' }}>{T.unknown}</span>
  if (label.kind === 'role') {
    return (
      <span title={T.hiddenAccount}>
        <RoleName role={label.role} /> <span className="font-ui text-[10px]" style={{ color: '#94a3b8' }}>({T.hiddenAccount})</span>
      </span>
    )
  }
  const text = label.kind === 'name' ? label.text : `${label.customer ? T.customer : T.staffMember} · ${label.text}`
  return (
    <span>
      <button type="button" onClick={() => item.actorId && onFilter(item.actorId)} title={T.filterByThis} className="underline-offset-2 hover:underline text-left" style={{ color: NAVY }}>
        {label.kind === 'name' ? <span data-i18n-skip>{text}</span> : <>{label.customer ? T.customer : T.staffMember} · <span data-i18n-skip>{label.text}</span></>}
      </button>
      {label.role && (
        <>
          {' '}
          <RoleName role={label.role} className="font-ui text-[10px] uppercase tracking-wider" style={{ color: '#94a3b8' }} />
        </>
      )}
    </span>
  )
}

function SubjectCell({ item, onFilter }: { item: AuditItem; onFilter: (subjectId: string) => void }) {
  if (!item.subjectId) return <span style={{ color: '#94a3b8' }}>—</span>
  return (
    <button type="button" onClick={() => onFilter(item.subjectId!)} title={T.filterByThis} className="hover:underline text-left" style={{ color: NAVY }}>
      {item.subjectName ? <span data-i18n-skip>{item.subjectName}</span> : <>{item.subjectType === 'CUSTOMER' ? T.customer : T.staffMember} · <span data-i18n-skip>{shortId(item.subjectId)}</span></>}
    </button>
  )
}

function DetailsRow({ item }: { item: AuditItem }) {
  const entries = Object.entries(item.details ?? {})
  return (
    <tr style={{ background: '#f8fafc' }}>
      <td colSpan={7} className="px-4 py-3">
        <div className="font-ui text-[11px] font-700 uppercase tracking-wider mb-1.5" style={{ color: '#94a3b8' }}>{T.details}</div>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 font-mono text-[11px]" style={{ color: '#334155' }} data-i18n-skip>
          <dt>id</dt>
          <dd className="break-all">{item.id}</dd>
          {item.entityType && (
            <>
              <dt>entity</dt>
              <dd className="break-all">{item.entityType} · {item.entityId}</dd>
            </>
          )}
          {item.actorId && (
            <>
              <dt>actor_id</dt>
              <dd className="break-all">{item.actorId}</dd>
            </>
          )}
          {item.subjectId && (
            <>
              <dt>subject_id</dt>
              <dd className="break-all">{item.subjectId}</dd>
            </>
          )}
          {entries.map(([key, value]) => (
            <div key={key} className="contents">
              <dt>{key}</dt>
              <dd className="break-all">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
            </div>
          ))}
        </dl>
        {entries.length === 0 && <div className="font-ui text-[11px] mt-1" style={{ color: '#94a3b8' }}>{T.noDetails}</div>}
      </td>
    </tr>
  )
}

export default function ApiAuditPanel() {
  const { staff, refreshStaff } = useAuth()
  const viewer: StaffViewer | null = staff ? { id: staff.id, role: staff.role, permissions: staff.permissions } : null
  const [filter, setFilter] = useState<AuditFilter>(() => defaultFilter(new Date()))
  const [items, setItems] = useState<AuditItem[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [types, setTypes] = useState<string[]>([])
  const [staffRows, setStaffRows] = useState<StaffRow[]>([])
  const [teams, setTeams] = useState<Record<string, string>>({})
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmExport, setConfirmExport] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [stepUpRetry, setStepUpRetry] = useState<(() => void) | null>(null)
  const pickStaff = canPickStaffActor(viewer)
  const teamsAllowed = canManageTeams(viewer)

  const handleError = useCallback(
    async (err: unknown) => {
      if (err instanceof ApiRequestError && (err.status === 401 || err.code === 'stage_required')) {
        await refreshStaff()
        return
      }
      setError(describeError(err))
    },
    [refreshStaff],
  )

  const load = useCallback(
    async (more: string | null) => {
      setLoading(true)
      setError('')
      try {
        const query = filterToQuery(filter)
        query.set('limit', String(PAGE_SIZE))
        if (more) query.set('before', more)
        const page = await authApi.get<{ items: AuditItem[]; nextCursor: string | null }>(`/admin/audit?${query}`)
        setItems(previous => (more && previous ? [...previous, ...page.items] : page.items))
        setCursor(page.nextCursor)
      } catch (err) {
        await handleError(err)
      } finally {
        setLoading(false)
      }
    },
    [filter, handleError],
  )

  useEffect(() => {
    void load(null)
  }, [load])

  useEffect(() => {
    void (async () => {
      try {
        setTypes((await authApi.get<{ items: string[] }>('/admin/audit/types')).items)
      } catch {
        setTypes([])
      }
      if (pickStaff) {
        try {
          setStaffRows((await authApi.get<{ items: StaffRow[] }>('/admin/staff')).items)
        } catch {
          setStaffRows([])
        }
      }
      if (teamsAllowed) {
        try {
          const rows = (await authApi.get<{ items: { id: string; name: string }[] }>('/admin/teams')).items
          setTeams(Object.fromEntries(rows.map(row => [row.id, row.name])))
        } catch {
          setTeams({})
        }
      }
    })()
  }, [pickStaff, teamsAllowed])

  if (!viewer) return null
  const categories = categoriesFor(viewer)
  const update = (patch: Partial<AuditFilter>) => setFilter(current => ({ ...current, ...patch }))

  const runExport = async () => {
    setExporting(true)
    setError('')
    setNotice('')
    try {
      const { blob, disposition } = await authApi.download(`/admin/audit/export.csv?${filterToQuery(filter)}`)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = fileNameFrom(disposition)
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setNotice(T.exportDone)
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'step_up_required') setStepUpRetry(() => () => void runExport())
      else await handleError(err)
    } finally {
      setExporting(false)
    }
  }

  const actorChoices = [
    { id: '', label: T.everyone, skip: false },
    { id: viewer.id, label: T.me, skip: false },
    ...staffRows.filter(row => row.id !== viewer.id).map(row => ({ id: row.id, label: row.displayName, skip: true })),
  ]
  // A filter set by clicking a row may name someone outside the list (e.g. a customer): keep it selectable.
  if (filter.actorId && !actorChoices.some(choice => choice.id === filter.actorId)) actorChoices.push({ id: filter.actorId, label: shortId(filter.actorId), skip: true })

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h2 className="font-display font-700 text-[22px]" style={{ color: NAVY }}>{T.title}</h2>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load(null)} className="rounded-md font-ui text-[12px] font-600 px-4 py-2" style={outlineButton}>{T.refresh}</button>
          {canExportAudit(viewer) && (
            <button type="button" onClick={() => setConfirmExport(true)} disabled={exporting || !exportRangeOk(filter)} title={exportRangeOk(filter) ? undefined : T.exportRange} className="rounded-md font-ui text-[12px] font-600 px-4 py-2 text-white disabled:opacity-50" style={{ background: BLUE }}>
              {exporting ? T.exporting : T.exportCsv}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className="font-ui text-[11px]" style={{ color: '#64748b' }}>
          <span className="block mb-1">{T.fromDay}</span>
          <input type="date" value={filter.fromDay} max={filter.toDay || undefined} onChange={e => update({ fromDay: e.target.value })} className={selectClass} style={inputStyle} />
        </label>
        <label className="font-ui text-[11px]" style={{ color: '#64748b' }}>
          <span className="block mb-1">{T.toDay}</span>
          <input type="date" value={filter.toDay} min={filter.fromDay || undefined} onChange={e => update({ toDay: e.target.value })} className={selectClass} style={inputStyle} />
        </label>
        {categories.length > 1 && (
          <select value={filter.category} onChange={e => update({ category: e.target.value as AuditFilter['category'] })} aria-label={T.colCategory} className={selectClass} style={inputStyle}>
            <option value="">{T.allCategories}</option>
            {categories.map(category => <option key={category} value={category}>{CATEGORY_LABELS[category]}</option>)}
          </select>
        )}
        <select value={filter.type} onChange={e => update({ type: e.target.value })} aria-label={T.colAction} className={selectClass} style={inputStyle}>
          <option value="">{T.allActions}</option>
          {types.map(type => <option key={type} value={type} data-i18n-skip>{type}</option>)}
        </select>
        <select value={filter.outcome} onChange={e => update({ outcome: e.target.value as AuditFilter['outcome'] })} aria-label={T.colOutcome} className={selectClass} style={inputStyle}>
          <option value="">{T.allOutcomes}</option>
          {(Object.keys(OUTCOME_LABELS) as (keyof typeof OUTCOME_LABELS)[]).map(outcome => <option key={outcome} value={outcome}>{OUTCOME_LABELS[outcome]}</option>)}
        </select>
        <select value={filter.actorId} onChange={e => update({ actorId: e.target.value })} aria-label={T.colActor} className={selectClass} style={inputStyle}>
          {actorChoices.map(choice => <option key={choice.id || 'all'} value={choice.id} {...(choice.skip ? { 'data-i18n-skip': true } : {})}>{choice.label}</option>)}
        </select>
        {filter.subjectId && (
          <span className="rounded-md font-ui text-[11px] px-2.5 py-1.5" style={{ ...outlineButton, color: NAVY }}>
            {T.colSubject}: <span data-i18n-skip>{shortId(filter.subjectId)}</span>{' '}
            <button type="button" onClick={() => update({ subjectId: '' })} aria-label={T.clear} className="ml-1">×</button>
          </span>
        )}
        <button type="button" onClick={() => setFilter(defaultFilter(new Date()))} className="rounded-md font-ui text-[12px] font-600 px-3 py-1.5" style={outlineButton}>{T.clear}</button>
      </div>

      <Notice message={notice} />
      <ErrorText message={error} />

      <div className="rounded-md overflow-x-auto bg-white" style={{ border: '1px solid var(--nb-border)' }}>
        <table className="w-full min-w-[860px] text-left">
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid var(--nb-border)' }}>
              {[T.colTime, T.colCategory, T.colAction, T.colOutcome, T.colActor, T.colSubject, T.colTeam].map(label => (
                <th key={label} className="px-4 py-2.5 font-ui text-[11px] font-700 uppercase tracking-wider" style={{ color: '#64748b' }}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items?.map(item => (
              <FragmentRow key={item.id} item={item} open={expanded === item.id} onToggle={() => setExpanded(expanded === item.id ? null : item.id)} teamName={item.teamId ? teams[item.teamId] : undefined} onActor={actorId => update({ actorId })} onSubject={subjectId => update({ subjectId })} />
            ))}
            {items && items.length === 0 && !loading && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center font-ui text-[13px]" style={{ color: '#94a3b8' }}>{T.empty}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex justify-center">
        {loading ? (
          <span className="font-ui text-[12px]" style={{ color: '#94a3b8' }}>{T.loading}</span>
        ) : (
          cursor && <button type="button" onClick={() => void load(cursor)} className="rounded-md font-ui text-[12px] font-600 px-4 py-2" style={outlineButton}>{T.loadMore}</button>
        )}
      </div>

      <ConfirmModal
        open={confirmExport}
        title={T.exportTitle}
        message={exportRangeOk(filter) ? T.exportConfirm : T.exportRange}
        confirmLabel={T.confirmExport}
        onClose={() => setConfirmExport(false)}
        onConfirm={() => {
          setConfirmExport(false)
          if (exportRangeOk(filter)) void runExport()
        }}
      />
      <StepUpDialog
        open={stepUpRetry !== null}
        onClose={() => setStepUpRetry(null)}
        onConfirmed={() => {
          const retry = stepUpRetry
          setStepUpRetry(null)
          retry?.()
        }}
      />
    </div>
  )
}

function FragmentRow({ item, open, onToggle, teamName, onActor, onSubject }: { item: AuditItem; open: boolean; onToggle: () => void; teamName: string | undefined; onActor: (id: string) => void; onSubject: (id: string) => void }) {
  return (
    <>
      <tr style={{ borderBottom: '1px solid var(--nb-border)' }}>
        <td className="px-4 py-2.5 align-top font-ui text-[12px] whitespace-nowrap" style={{ color: 'var(--nb-text-secondary)' }}>
          <button type="button" onClick={onToggle} aria-expanded={open} className="text-left hover:underline" style={{ color: NAVY }}>
            <span aria-hidden="true">{open ? '▾' : '▸'}</span> <span data-i18n-skip>{new Date(item.at).toLocaleString()}</span>
          </button>
        </td>
        <td className="px-4 py-2.5 align-top">
          <Badge text={CATEGORY_LABELS[item.category] ?? item.category} colors={item.category === 'SECURITY' ? { background: '#eef2ff', color: '#3730a3' } : { background: '#f1f5f9', color: '#475569' }} />
        </td>
        <td className="px-4 py-2.5 align-top font-mono text-[11px] break-all" style={{ color: NAVY }} data-i18n-skip>{item.type}</td>
        <td className="px-4 py-2.5 align-top">
          <Badge text={OUTCOME_LABELS[item.outcome as keyof typeof OUTCOME_LABELS] ?? item.outcome} colors={OUTCOME_COLORS[item.outcome] ?? { background: '#f1f5f9', color: '#475569' }} skip={!(item.outcome in OUTCOME_LABELS)} />
        </td>
        <td className="px-4 py-2.5 align-top font-ui text-[12px]"><ActorCell item={item} onFilter={onActor} /></td>
        <td className="px-4 py-2.5 align-top font-ui text-[12px]"><SubjectCell item={item} onFilter={onSubject} /></td>
        <td className="px-4 py-2.5 align-top font-ui text-[12px]" style={{ color: 'var(--nb-text-secondary)' }}>
          {item.teamId ? <span data-i18n-skip>{teamName ?? shortId(item.teamId)}</span> : '—'}
        </td>
      </tr>
      {open && <DetailsRow item={item} />}
    </>
  )
}
