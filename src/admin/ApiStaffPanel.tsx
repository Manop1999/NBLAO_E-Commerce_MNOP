/*
 * Admin Portal → Staff in API mode (P1-03): list staff accounts, invite a colleague (one-time setup link), edit name,
 * role and team, suspend / disable / reactivate, issue setup and password reset links, reset 2FA, and manage teams.
 *
 * The server (server/src/auth/adminStaff.ts) is the only authority: Super Admins see and manage every account; Admins
 * only Manager, Sales, Warehouse and Accountant accounts; nobody changes their own role or status; the last active
 * Super Admin stays; every change needs a fresh 2FA (step-up, retried after the confirmation) and is audited.
 * Buttons are hidden here only for convenience (staffRules.ts); hiding is never the protection.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth'
import { ApiRequestError, authApi, describeError } from '../auth/apiClient'
import type { StaffRole } from '../auth/types'
import { ConfirmModal, Modal } from '../components/Modal'
import { BLUE, ErrorText, inputClass, inputStyle, LinkDialog, NAVY, Notice, smallButton, StepUpDialog, type IssuedLink } from './shared'
import {
  ALL_STAFF_ROLES,
  assignableRoles,
  canManageTeams,
  filterStaff,
  PRIVILEGED_STAFF_ROLES,
  ROLE_LABELS,
  roleOptionsFor,
  rowActions,
  STATUS_LABELS,
  type StaffFilter,
  type StaffRow,
  type StaffStatus,
  type StaffViewer,
} from './staffRules'
import { STAFF_TEXTS as T } from './staffTexts'

interface Team {
  id: string
  name: string
  staffCount: number
  customerCount: number
}

type StatusAction = 'suspend' | 'disable' | 'reactivate' | 'mfaReset'

const STATUS_FOR: Record<Exclude<StatusAction, 'mfaReset'>, StaffStatus> = { suspend: 'SUSPENDED', disable: 'DISABLED', reactivate: 'ACTIVE' }
const ACTION_TEXT: Record<StatusAction, { title: string; message: string; label: string; done: string; danger: boolean }> = {
  suspend: { title: T.suspendTitle, message: T.suspendText, label: T.suspend, done: T.suspended, danger: false },
  disable: { title: T.disableTitle, message: T.disableText, label: T.disable, done: T.disabled, danger: true },
  reactivate: { title: T.reactivateTitle, message: T.reactivateText, label: T.reactivate, done: T.reactivated, danger: false },
  mfaReset: { title: T.mfaResetTitle, message: T.mfaResetText, label: T.mfaReset, done: T.mfaWasReset, danger: true },
}

const STATUS_COLORS: Record<StaffStatus, [string, string]> = {
  ACTIVE: ['#dcfce7', '#166534'],
  SUSPENDED: ['#fef3c7', '#92400e'],
  DISABLED: ['#f1f5f9', '#475569'],
}

const outlineButton = { border: '1px solid var(--nb-border)', color: '#475569' }
const labelClass = 'font-ui text-[12px] font-600'

function Badge({ text, colors }: { text: string; colors: [string, string] }) {
  return (
    <span className="inline-block rounded-sm font-ui text-[10px] font-700 tracking-wide uppercase px-2 py-0.5" style={{ background: colors[0], color: colors[1] }}>
      {text}
    </span>
  )
}

/** Runs a staff API call; on step_up_required asks for a fresh 2FA code and retries the same call. */
type Runner = (call: () => Promise<void>) => Promise<void>

function TeamSelect({ id, value, teams, onChange }: { id: string; value: string; teams: Team[]; onChange: (value: string) => void }) {
  return (
    <select id={id} value={value} onChange={e => onChange(e.target.value)} className={inputClass} style={inputStyle}>
      <option value="">{T.noTeam}</option>
      {teams.map(team => (
        <option key={team.id} value={team.id} data-i18n-skip>
          {team.name}
        </option>
      ))}
    </select>
  )
}

function InviteDialog({ open, viewer, teams, run, onClose, onInvited }: { open: boolean; viewer: StaffViewer; teams: Team[]; run: Runner; onClose: () => void; onInvited: (link: IssuedLink) => void }) {
  const roles = assignableRoles(viewer)
  const [form, setForm] = useState({ email: '', displayName: '', role: '' as '' | StaffRole, teamId: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) {
      setForm({ email: '', displayName: '', role: roles.includes('SALES') ? 'SALES' : (roles[0] ?? ''), teamId: '' })
      setError('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    const body = { email: form.email.trim(), displayName: form.displayName.trim(), role: form.role, teamId: form.teamId || null }
    await run(async () => {
      try {
        const result = await authApi.post<{ link: IssuedLink }>('/admin/staff', body, 'staff')
        onInvited(result.link)
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === 'step_up_required') throw err
        setError(describeError(err))
      }
    })
    setBusy(false)
  }

  return (
    <Modal open={open} onClose={onClose} title={T.invite} maxWidth={480}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="font-ui text-[12px]" style={{ color: 'var(--nb-text-secondary)' }}>{T.inviteHint}</p>
        <ErrorText message={error} />
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-invite-email">{T.email}</label>
        <input id="staff-invite-email" type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className={inputClass} style={inputStyle} data-i18n-skip />
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-invite-name">{T.displayName}</label>
        <input id="staff-invite-name" required maxLength={100} value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} className={inputClass} style={inputStyle} data-i18n-skip />
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-invite-role">{T.role}</label>
        <select id="staff-invite-role" value={form.role} onChange={e => setForm({ ...form, role: e.target.value as StaffRole })} className={inputClass} style={inputStyle}>
          {roles.map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
        </select>
        {form.role && PRIVILEGED_STAFF_ROLES.has(form.role) && <p className="font-ui text-[11px]" style={{ color: '#92400e' }}>{T.privilegedHint}</p>}
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-invite-team">{T.team}</label>
        <TeamSelect id="staff-invite-team" value={form.teamId} teams={teams} onChange={teamId => setForm({ ...form, teamId })} />
        <button type="submit" disabled={busy || !form.role} className="rounded-md font-ui text-[13px] font-600 py-2.5 text-white disabled:opacity-50" style={{ background: BLUE }}>
          {busy ? T.wait : T.sendInvitation}
        </button>
      </form>
    </Modal>
  )
}

function EditDialog({ row, viewer, teams, run, onClose, onSaved }: { row: StaffRow | null; viewer: StaffViewer; teams: Team[]; run: Runner; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ displayName: '', role: '' as '' | StaffRole, teamId: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (row) setForm({ displayName: row.displayName, role: row.role, teamId: row.team?.id ?? '' })
    setError('')
  }, [row])
  if (!row) return null
  const roleOptions = roleOptionsFor(viewer, row)
  const self = row.id === viewer.id

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const body: Record<string, unknown> = {}
    if (form.displayName.trim() !== row.displayName) body.displayName = form.displayName.trim()
    if (form.role && form.role !== row.role) body.role = form.role
    if ((form.teamId || null) !== (row.team?.id ?? null)) body.teamId = form.teamId || null
    if (Object.keys(body).length === 0) return onClose()
    setBusy(true)
    setError('')
    await run(async () => {
      try {
        await authApi.patch(`/admin/staff/${row.id}`, body, 'staff')
        onSaved()
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === 'step_up_required') throw err
        setError(describeError(err))
      }
    })
    setBusy(false)
  }

  return (
    <Modal open onClose={onClose} title={T.editTitle} maxWidth={480}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="font-ui text-[12px]" style={{ color: '#8f9faf' }} data-i18n-skip>{row.email}</div>
        <ErrorText message={error} />
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-edit-name">{T.displayName}</label>
        <input id="staff-edit-name" required maxLength={100} value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} className={inputClass} style={inputStyle} data-i18n-skip />
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-edit-role">{T.role}</label>
        <select id="staff-edit-role" value={form.role} disabled={roleOptions.length === 0} onChange={e => setForm({ ...form, role: e.target.value as StaffRole })} className={`${inputClass} disabled:opacity-60`} style={inputStyle}>
          {(roleOptions.length > 0 ? roleOptions : [row.role]).map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
        </select>
        {self && <p className="font-ui text-[11px]" style={{ color: '#92400e' }}>{T.ownAccount}</p>}
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-edit-team">{T.team}</label>
        <TeamSelect id="staff-edit-team" value={form.teamId} teams={teams} onChange={teamId => setForm({ ...form, teamId })} />
        {!self && <p className="font-ui text-[11px]" style={{ color: '#94a3b8' }}>{T.signOutWarning}</p>}
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={onClose} className="rounded-md font-ui text-[13px] px-5 py-2.5" style={outlineButton}>{T.cancel}</button>
          <button type="submit" disabled={busy || !form.displayName.trim()} className="rounded-md font-ui text-[13px] font-600 px-5 py-2.5 text-white disabled:opacity-50" style={{ background: BLUE }}>
            {busy ? T.wait : T.saveChanges}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function TeamsDialog({ open, teams, onClose, onCreate }: { open: boolean; teams: Team[]; onClose: () => void; onCreate: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Modal open={open} onClose={onClose} title={T.teamsTitle} maxWidth={520}>
      <div className="rounded-md overflow-hidden mb-4" style={{ border: '1px solid var(--nb-border)' }}>
        <table className="w-full">
          <thead>
            <tr style={{ background: 'var(--nb-surface)' }}>
              {[T.team, T.colStaffCount, T.colCustomerCount].map(heading => (
                <th key={heading} className="px-3 py-2 text-left font-ui text-[10px] font-700 tracking-widest uppercase" style={{ color: '#8f9faf' }}>{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {teams.length === 0 && <tr><td colSpan={3} className="px-3 py-3 font-ui text-[12px]" style={{ color: '#94a3b8' }}>{T.noTeams}</td></tr>}
            {teams.map(team => (
              <tr key={team.id} style={{ borderTop: '1px solid var(--nb-bg)' }}>
                <td className="px-3 py-2 font-ui text-[12px] font-600" style={{ color: NAVY }} data-i18n-skip>{team.name}</td>
                <td className="px-3 py-2 font-ui text-[12px]" data-i18n-skip>{team.staffCount}</td>
                <td className="px-3 py-2 font-ui text-[12px]" data-i18n-skip>{team.customerCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={async event => {
          event.preventDefault()
          setBusy(true)
          const problem = await onCreate(name.trim())
          setError(problem ?? '')
          if (!problem) setName('')
          setBusy(false)
        }}
      >
        <ErrorText message={error} />
        <label className={labelClass} style={{ color: NAVY }} htmlFor="staff-team-name">{T.teamName}</label>
        <div className="flex gap-2">
          <input id="staff-team-name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} className={inputClass} style={inputStyle} data-i18n-skip />
          <button type="submit" disabled={busy || !name.trim()} className="rounded-md font-ui text-[12px] font-600 px-4 py-2 text-white whitespace-nowrap disabled:opacity-50" style={{ background: BLUE }}>
            {busy ? T.wait : T.createTeam}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default function ApiStaffPanel() {
  const { staff, refreshStaff } = useAuth()
  const viewer: StaffViewer | null = staff ? { id: staff.id, role: staff.role, permissions: staff.permissions } : null
  const [rows, setRows] = useState<StaffRow[] | null>(null)
  const [teams, setTeams] = useState<Team[]>([])
  const [filter, setFilter] = useState<StaffFilter>({ role: '', status: '', query: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [inviting, setInviting] = useState(false)
  const [editing, setEditing] = useState<StaffRow | null>(null)
  const [confirming, setConfirming] = useState<{ row: StaffRow; action: StatusAction } | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [showTeams, setShowTeams] = useState(false)
  const [link, setLink] = useState<{ link: IssuedLink; title: string } | null>(null)
  const [stepUpRetry, setStepUpRetry] = useState<(() => void) | null>(null)
  const teamsAllowed = canManageTeams(viewer)

  /** Signed-out or unfinished sessions go back to sign-in; everything else becomes a message. */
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

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setRows((await authApi.get<{ items: StaffRow[] }>('/admin/staff')).items)
    } catch (err) {
      await handleError(err)
    } finally {
      setLoading(false)
    }
  }, [handleError])

  const loadTeams = useCallback(async () => {
    if (!teamsAllowed) return
    try {
      setTeams((await authApi.get<{ items: Team[] }>('/admin/teams')).items)
    } catch {
      setTeams([])
    }
  }, [teamsAllowed])

  useEffect(() => {
    void load()
    void loadTeams()
  }, [load, loadTeams])

  const run: Runner = useCallback(
    async call => {
      setError('')
      try {
        await call()
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === 'step_up_required') {
          setStepUpRetry(() => () => void run(call))
          return
        }
        await handleError(err)
      }
    },
    [handleError],
  )

  const visible = useMemo(() => (rows ? filterStaff(rows, filter) : []), [rows, filter])

  if (!viewer) return null

  const doAction = async () => {
    if (!confirming) return
    const { row, action } = confirming
    setConfirmBusy(true)
    setNotice('')
    await run(async () => {
      if (action === 'mfaReset') await authApi.post(`/admin/staff/${row.id}/mfa-reset`, {}, 'staff')
      else await authApi.patch(`/admin/staff/${row.id}`, { status: STATUS_FOR[action] }, 'staff')
      setNotice(ACTION_TEXT[action].done)
      await load()
    })
    setConfirming(null)
    setConfirmBusy(false)
  }

  const issueLink = (row: StaffRow, kind: 'setup' | 'reset') =>
    run(async () => {
      const result = await authApi.post<{ link: IssuedLink }>(`/admin/staff/${row.id}/${kind}-link`, {}, 'staff')
      setLink({ link: result.link, title: kind === 'setup' ? T.setupLinkTitle : T.resetLink })
    })

  const createTeam = async (name: string): Promise<string | null> => {
    try {
      await authApi.post('/admin/teams', { name }, 'staff')
      setNotice(T.teamCreated)
      await loadTeams()
      return null
    } catch (err) {
      if (err instanceof ApiRequestError && (err.status === 401 || err.code === 'stage_required')) await refreshStaff()
      return describeError(err)
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h2 className="font-display font-700 text-[22px]" style={{ color: NAVY }}>{T.title}</h2>
        <div className="flex gap-2">
          {teamsAllowed && (
            <button type="button" onClick={() => setShowTeams(true)} className="rounded-md font-ui text-[12px] font-600 px-4 py-2" style={outlineButton}>{T.teams}</button>
          )}
          {assignableRoles(viewer).length > 0 && (
            <button type="button" onClick={() => setInviting(true)} className="rounded-md font-ui text-[12px] font-600 px-4 py-2 text-white" style={{ background: BLUE }}>{T.invite}</button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input value={filter.query} onChange={e => setFilter({ ...filter, query: e.target.value })} placeholder={T.search} aria-label={T.search} className="rounded-md font-ui text-[12px] px-3 py-1.5 w-[220px]" style={inputStyle} />
        <select value={filter.role} onChange={e => setFilter({ ...filter, role: e.target.value as StaffFilter['role'] })} aria-label={T.role} className="rounded-md font-ui text-[12px] px-2 py-1.5" style={inputStyle}>
          <option value="">{T.allRoles}</option>
          {ALL_STAFF_ROLES.filter(role => viewer.role === 'SUPER_ADMIN' || !PRIVILEGED_STAFF_ROLES.has(role)).map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
        </select>
        <select value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value as StaffFilter['status'] })} aria-label={T.colStatus} className="rounded-md font-ui text-[12px] px-2 py-1.5" style={inputStyle}>
          <option value="">{T.allStatuses}</option>
          {(Object.keys(STATUS_LABELS) as StaffStatus[]).map(status => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
        </select>
        <button type="button" onClick={() => void load()} className="rounded-md font-ui text-[12px] px-3 py-1.5" style={outlineButton}>{T.refresh}</button>
        {rows && <span className="font-ui text-[12px] ml-auto" style={{ color: '#94a3b8' }} data-i18n-skip>{visible.length} / {rows.length}</span>}
      </div>

      <ErrorText message={error} />
      <Notice message={notice} />

      <div className="rounded-lg bg-white overflow-x-auto" style={{ border: '1px solid var(--nb-border)' }}>
        <table className="w-full" style={{ minWidth: 860 }}>
          <thead>
            <tr style={{ background: 'var(--nb-surface)', borderBottom: '1px solid var(--nb-border)' }}>
              {[T.colName, T.colRole, T.colTeam, T.colStatus, T.colMfa, T.colLastSignIn, T.colActions].map(heading => (
                <th key={heading} className="px-4 py-3 text-left font-ui text-[10px] font-700 tracking-widest uppercase" style={{ color: '#8f9faf' }}>{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && !rows && <tr><td colSpan={7} className="px-4 py-6 font-ui text-[13px]" style={{ color: '#94a3b8' }}>{T.loading}</td></tr>}
            {rows && visible.length === 0 && <tr><td colSpan={7} className="px-4 py-6 font-ui text-[13px]" style={{ color: '#94a3b8' }}>{T.empty}</td></tr>}
            {visible.map((row, index) => {
              const actions = rowActions(viewer, row)
              return (
                <tr key={row.id} style={{ borderBottom: '1px solid var(--nb-bg)', background: index % 2 === 0 ? '#fff' : 'var(--nb-surface)' }}>
                  <td className="px-4 py-3 align-top">
                    <div className="font-ui text-[12px] font-600" style={{ color: NAVY }}>
                      <span data-i18n-skip>{row.displayName}</span>
                      {row.id === viewer.id && <span className="ml-1.5 font-ui text-[10px]" style={{ color: BLUE }}>({T.you})</span>}
                    </div>
                    <div className="font-ui text-[11px]" style={{ color: '#8f9faf' }} data-i18n-skip>{row.email}</div>
                  </td>
                  <td className="px-4 py-3 align-top font-ui text-[12px]" style={{ color: 'var(--nb-text-secondary)' }}>{ROLE_LABELS[row.role]}</td>
                  <td className="px-4 py-3 align-top font-ui text-[12px]" style={{ color: 'var(--nb-text-secondary)' }}>
                    {row.team ? <span data-i18n-skip>{row.team.name}</span> : <span>{T.noTeam}</span>}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <Badge text={STATUS_LABELS[row.status]} colors={STATUS_COLORS[row.status]} />
                    {row.setupPending && <div className="mt-1"><Badge text={T.setupPending} colors={['#eef2ff', '#4338ca']} /></div>}
                  </td>
                  <td className="px-4 py-3 align-top font-ui text-[12px]" style={{ color: row.mfaEnabled ? '#166534' : '#b45309' }}>{row.mfaEnabled ? T.mfaOn : T.mfaOff}</td>
                  <td className="px-4 py-3 align-top font-ui text-[12px]" style={{ color: 'var(--nb-text-secondary)' }}>
                    {row.lastLoginAt ? <span data-i18n-skip>{new Date(row.lastLoginAt).toLocaleString()}</span> : <span>{T.never}</span>}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap gap-1.5">
                      {actions.edit && <button type="button" onClick={() => setEditing(row)} className={smallButton} style={outlineButton}>{T.edit}</button>}
                      {actions.suspend && <button type="button" onClick={() => setConfirming({ row, action: 'suspend' })} className={smallButton} style={outlineButton}>{T.suspend}</button>}
                      {actions.disable && <button type="button" onClick={() => setConfirming({ row, action: 'disable' })} className={smallButton} style={{ border: '1px solid #fecaca', color: '#b91c1c' }}>{T.disable}</button>}
                      {actions.reactivate && <button type="button" onClick={() => setConfirming({ row, action: 'reactivate' })} className={smallButton} style={outlineButton}>{T.reactivate}</button>}
                      {actions.setupLink && <button type="button" onClick={() => void issueLink(row, 'setup')} className={smallButton} style={outlineButton}>{T.setupLink}</button>}
                      {actions.resetLink && <button type="button" onClick={() => void issueLink(row, 'reset')} className={smallButton} style={outlineButton}>{T.resetLink}</button>}
                      {actions.mfaReset && <button type="button" onClick={() => setConfirming({ row, action: 'mfaReset' })} className={smallButton} style={{ border: '1px solid #fecaca', color: '#b91c1c' }}>{T.mfaReset}</button>}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <InviteDialog
        open={inviting}
        viewer={viewer}
        teams={teams}
        run={run}
        onClose={() => setInviting(false)}
        onInvited={issued => {
          setInviting(false)
          setNotice(T.invited)
          setLink({ link: issued, title: T.setupLinkTitle })
          void load()
        }}
      />
      <EditDialog
        row={editing}
        viewer={viewer}
        teams={teams}
        run={run}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          setNotice(T.saved)
          void load()
        }}
      />
      <ConfirmModal
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        onConfirm={() => void doAction()}
        title={confirming ? ACTION_TEXT[confirming.action].title : ''}
        message={confirming ? ACTION_TEXT[confirming.action].message : ''}
        confirmLabel={confirming ? ACTION_TEXT[confirming.action].label : T.confirm}
        confirmDanger={confirming ? ACTION_TEXT[confirming.action].danger : false}
        loading={confirmBusy}
      />
      <TeamsDialog open={showTeams} teams={teams} onClose={() => setShowTeams(false)} onCreate={createTeam} />
      <LinkDialog link={link?.link ?? null} title={link?.title ?? ''} onClose={() => setLink(null)} />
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
