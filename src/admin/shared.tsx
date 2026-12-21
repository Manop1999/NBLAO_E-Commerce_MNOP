/*
 * Building blocks shared by the API-mode Admin panels (customers, staff): styles, the step-up (fresh 2FA) dialog and
 * the one-time link dialog. One-time links are shown once, kept in memory only and excluded from page translation.
 */
import { useState } from 'react'
import { useAuth } from '../auth'
import { authApi, describeError } from '../auth/apiClient'
import { Modal } from '../components/Modal'
import type { StaffRole } from '../auth/types'
import { ROLE_LABELS } from './staffRules'

export const NAVY = 'var(--nb-navy)'
export const BLUE = 'var(--nb-primary)'

export interface IssuedLink {
  path: string
  expiresAt: string
}

export const fullLink = (link: IssuedLink) => `${window.location.origin}${import.meta.env.BASE_URL}${link.path}`

export const inputClass = 'rounded-md w-full font-ui text-[13px] px-3 py-2 outline-none'
export const inputStyle = { border: '1px solid var(--nb-border)', color: NAVY, background: '#fff' }
export const smallButton = 'rounded-sm font-ui text-[11px] font-600 px-2.5 py-1 whitespace-nowrap'

/*
 * Role names stay in English in every language (Super Admin, Sales, …). The page translator skips elements marked
 * data-i18n-skip; without it "Sales" would become the Lao/Thai menu word for selling. Render role names only through
 * these two components (a test checks that ROLE_LABELS is not used anywhere else in the UI).
 */
export function RoleName({ role, className, style }: { role: StaffRole; className?: string; style?: React.CSSProperties }) {
  return <span className={className} style={style} data-i18n-skip>{ROLE_LABELS[role]}</span>
}

export function RoleOption({ role }: { role: StaffRole }) {
  return <option value={role} data-i18n-skip>{ROLE_LABELS[role]}</option>
}

export function ErrorText({ message }: { message: string }) {
  if (!message) return null
  return <div role="alert" className="rounded-md mb-3 px-3 py-2 font-ui text-[12px]" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c' }}>{message}</div>
}

export function Notice({ message }: { message: string }) {
  if (!message) return null
  return <div role="status" className="rounded-md mb-3 px-3 py-2 font-ui text-[12px]" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534' }}>{message}</div>
}

/** Fresh 2FA confirmation for sensitive actions (valid for 5 minutes on the server). */
export function StepUpDialog({ open, onClose, onConfirmed }: { open: boolean; onClose: () => void; onConfirmed: () => void }) {
  const { refreshStaff } = useAuth()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await authApi.post('/auth/staff/mfa/verify', { code: code.trim() }, 'staff')
      setCode('')
      await refreshStaff()
      onConfirmed()
    } catch (err) {
      setError(describeError(err))
      await refreshStaff()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Confirm with your authenticator" maxWidth={420}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="font-ui text-[13px]" style={{ color: 'var(--nb-text-secondary)' }}>This action needs a fresh two-factor confirmation. Enter the current code from your authenticator app.</p>
        <ErrorText message={error} />
        <input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={20} className={inputClass} style={inputStyle} placeholder="123456" aria-label="Authentication code" data-i18n-skip />
        <button type="submit" disabled={busy || !code.trim()} className="rounded-md font-ui text-[13px] font-600 py-2.5 text-white disabled:opacity-50" style={{ background: BLUE }}>
          {busy ? 'Please wait…' : 'Confirm'}
        </button>
      </form>
    </Modal>
  )
}

export function LinkDialog({ link, title, onClose }: { link: IssuedLink | null; title: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  if (!link) return null
  const url = fullLink(link)
  return (
    <Modal open onClose={onClose} title={title} maxWidth={560}>
      <p className="font-ui text-[13px] mb-3" style={{ color: 'var(--nb-text-secondary)' }}>
        This link is shown only once and works only once. Share it only with this person, through a channel you trust. It expires on{' '}
        <span data-i18n-skip>{new Date(link.expiresAt).toLocaleString()}</span>.
      </p>
      <code data-i18n-skip className="block rounded-md px-3 py-2.5 font-mono text-[12px] break-all select-all mb-3" style={{ background: 'var(--nb-surface)', border: '1px solid var(--nb-border)', color: NAVY }}>
        {url}
      </code>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}
          className="rounded-md font-ui text-[12px] font-600 px-4 py-2 text-white"
          style={{ background: BLUE }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <button type="button" onClick={onClose} className="rounded-md font-ui text-[12px] px-4 py-2" style={{ border: '1px solid var(--nb-border)', color: '#475569' }}>
          Done
        </button>
      </div>
    </Modal>
  )
}
