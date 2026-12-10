import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { endOfMonth, format, parseISO, startOfMonth, subMonths } from 'date-fns'
import {
  Users, Plus, Shield, Building2, CheckCircle, Edit, Trash2, KeyRound,
  MessageCircle, MapPin, Send, ExternalLink, Wallet, CalendarOff, ClockAlert, FileSpreadsheet, FileDown,
} from 'lucide-react'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { useStaffContext } from '../../context/StaffContext'
import { useAttendanceContext } from '../../context/AttendanceContext'
import { useAttendanceRequestsContext } from '../../context/AttendanceRequestsContext'
import { useHolidaysContext } from '../../context/HolidaysContext'
import RegularizeAttendanceModal from '../../components/RegularizeAttendanceModal'
import { payoutFor, type PayBasis } from '../../lib/payroll'
import { buildAttendanceReport, dayKey, formatMinutes, punchMinutes } from '../../lib/attendanceReport'
import { formatCurrency } from '../../lib/format'
import { useToast } from '../../context/ToastContext'
import { useAuth } from '../../hooks/useAuth'
import { useClinicSettings } from '../../hooks/useClinicSettings'
import { useBillingSettings } from '../../hooks/useBillingSettings'
import { staffAdmin, whatsappNotify } from '../../lib/staffAdmin'
import { normalizePhone } from '../../lib/phone'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import type { Attendance, AttendanceRequest, ClinicSettings, Holiday, StaffProfile, UserRole, WhatsAppMessage } from '../../lib/types'

type SettingsTab = 'staff' | 'attendance' | 'payroll' | 'clinic' | 'whatsapp' | 'security'

const fieldClass =
  'w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#3d9cd6] focus:border-transparent'
const labelClass = 'block text-xs font-medium text-gray-700 mb-1'

export default function Settings() {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const [searchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    const t = searchParams.get('tab')
    return (t === 'attendance' || t === 'payroll' || t === 'clinic' || t === 'whatsapp' || t === 'security' ? t : 'staff') as SettingsTab
  })

  const tabs: { key: SettingsTab; label: string; icon: typeof Users; adminOnly?: boolean }[] = [
    { key: 'staff', label: 'Staff Management', icon: Users },
    { key: 'attendance', label: isAdmin ? 'Attendance' : 'My Attendance', icon: MapPin },
    { key: 'payroll', label: 'Payroll', icon: Wallet, adminOnly: true },
    { key: 'clinic', label: 'Clinic Settings', icon: Building2, adminOnly: true },
    { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, adminOnly: true },
    { key: 'security', label: 'Security', icon: Shield },
  ]
  const visibleTabs = tabs.filter(t => !t.adminOnly || isAdmin)

  return (
    <div className="space-y-5">
      <div className="flex gap-1 bg-white rounded-xl border border-gray-200 p-1 w-fit flex-wrap">
        {visibleTabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === key ? 'bg-[#3d9cd6] text-white' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'}`}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'staff' && <StaffTab isAdmin={isAdmin} />}
      {activeTab === 'attendance' && <AttendanceTab isAdmin={isAdmin} />}
      {activeTab === 'payroll' && isAdmin && <PayrollTab />}
      {activeTab === 'clinic' && isAdmin && <div className="space-y-5"><ClinicTab /><BillingSettingsCard /></div>}
      {activeTab === 'whatsapp' && isAdmin && <WhatsAppTab />}
      {activeTab === 'security' && <SecurityTab />}
    </div>
  )
}

// ============================================================
// STAFF MANAGEMENT
// ============================================================
function StaffTab({ isAdmin }: { isAdmin: boolean }) {
  const { staff, addStaff, updateStaff, deleteStaff, refresh } = useStaffContext()
  const toast = useToast()
  const [showInvite, setShowInvite] = useState(false)
  const [editTarget, setEditTarget] = useState<StaffProfile | null>(null)
  const [resetTarget, setResetTarget] = useState<StaffProfile | null>(null)
  const [resetResult, setResetResult] = useState<{ name: string; password: string; whatsappSent: boolean; whatsappError?: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<StaffProfile | null>(null)

  const confirmDelete = async () => {
    if (!deleteTarget) return
    if (isSupabaseConfigured) {
      // Server-side delete removes the login account too — otherwise the
      // phone number stays registered and can never be re-added
      const result = await staffAdmin({ action: 'delete', profile_id: deleteTarget.id })
      setDeleteTarget(null)
      if (result.ok) {
        await refresh()
        toast.success('Staff member and their login removed')
      } else {
        toast.error(result.error ?? 'Could not remove the staff member')
      }
      return
    }
    const ok = await deleteStaff(deleteTarget.id)
    setDeleteTarget(null)
    if (ok) {
      toast.success('Staff member removed')
    } else {
      toast.error('Could not remove the staff member')
    }
  }

  const toggleActive = async (member: StaffProfile) => {
    const result = await updateStaff({ ...member, is_active: !member.is_active })
    if (result) {
      toast.success(`${member.full_name} ${result.is_active ? 'activated' : 'deactivated'}`)
    } else {
      toast.error('Could not update the staff member')
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">{staff.length} staff members</p>
        {isAdmin && (
          <Button icon={<Plus size={16} />} onClick={() => setShowInvite(true)}>
            Invite Staff Member
          </Button>
        )}
      </div>

      <Card padding="none">
        <div className="px-5 py-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-900">Team Members</h3>
        </div>
        <div className="divide-y divide-gray-50">
          {staff.map(member => (
            <div key={member.id} className="px-5 py-4 flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-[#3d9cd6]/10 flex items-center justify-center text-[#3d9cd6] font-semibold text-sm flex-shrink-0">
                {member.full_name.split(' ').map(n => n[0]).join('').slice(0, 2)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-gray-900">{member.full_name}</p>
                  {member.role === 'admin' && <Badge variant="primary" size="sm">Admin</Badge>}
                </div>
                <p className="text-xs text-gray-500 mt-0.5">{member.phone || member.email || '—'}</p>
                {member.specialty && <p className="text-xs text-gray-400">{member.specialty}</p>}
              </div>
              <Badge variant={member.is_active ? 'success' : 'default'} dot>
                {member.is_active ? 'Active' : 'Inactive'}
              </Badge>
              {isAdmin && (
                <div className="flex items-center gap-1">
                  <button
                    aria-label="Edit staff member"
                    onClick={() => setEditTarget(member)}
                    className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                  >
                    <Edit size={14} />
                  </button>
                  {isSupabaseConfigured && (
                    <button
                      aria-label="Reset password"
                      title="Reset password"
                      onClick={() => setResetTarget(member)}
                      className="p-1.5 text-gray-400 hover:text-[#3d9cd6] hover:bg-[#3d9cd6]/10 rounded-lg transition-colors"
                    >
                      <KeyRound size={14} />
                    </button>
                  )}
                  {member.role !== 'admin' && (
                    <button
                      aria-label="Delete staff member"
                      onClick={() => setDeleteTarget(member)}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      {showInvite && (
        <InviteStaffModal
          onClose={() => setShowInvite(false)}
          addStaffLocally={addStaff}
          refresh={refresh}
        />
      )}

      {editTarget && (
        <EditStaffModal
          member={editTarget}
          onClose={() => setEditTarget(null)}
          updateStaff={updateStaff}
          onToggleActive={toggleActive}
        />
      )}

      {resetTarget && (
        <ResetPasswordModal
          member={resetTarget}
          onClose={() => setResetTarget(null)}
          onDone={async result => {
            setResetTarget(null)
            await refresh()
            setResetResult(result)
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title="Remove staff member?"
        message={`This removes ${deleteTarget?.full_name ?? ''}'s profile and login account — their number can be re-added later. Appointments and notes remain but lose the therapist link.`}
        confirmLabel="Remove"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {resetResult && (
        <CredentialsModal
          title={`New password for ${resetResult.name}`}
          password={resetResult.password}
          whatsappSent={resetResult.whatsappSent}
          whatsappError={resetResult.whatsappError}
          onClose={() => setResetResult(null)}
        />
      )}
    </div>
  )
}

interface InviteStaffModalProps {
  onClose: () => void
  addStaffLocally: (member: StaffProfile) => Promise<StaffProfile | null>
  refresh: () => Promise<void>
}

function InviteStaffModal({ onClose, addStaffLocally, refresh }: InviteStaffModalProps) {
  const toast = useToast()
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', role: 'therapist' as UserRole, specialty: '', password: '', monthly_salary: '', daily_working_hours: '8' })
  const [sendWhatsApp, setSendWhatsApp] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ password: string; whatsappSent: boolean; whatsappError?: string } | null>(null)

  const validate = (): boolean => {
    const errs: Record<string, string> = {}
    if (!form.full_name.trim()) errs.full_name = 'Name is required'
    if (!normalizePhone(form.phone)) errs.phone = 'Enter a valid mobile number, e.g. 9876543210'
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) errs.email = 'Enter a valid email or leave it empty'
    if (form.password && form.password.length < 8) errs.password = 'At least 8 characters, or leave empty to auto-generate'
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleInvite = async () => {
    if (!validate()) return
    setSending(true)

    if (!isSupabaseConfigured) {
      // Demo mode: create the profile locally, no real account or message
      const now = new Date().toISOString()
      await addStaffLocally({
        id: `staff-${Date.now()}`,
        user_id: `demo-${Date.now()}`,
        full_name: form.full_name.trim(),
        phone: normalizePhone(form.phone) ?? form.phone,
        email: form.email.trim() || undefined,
        role: form.role,
        specialty: form.specialty.trim() || undefined,
        monthly_salary: form.monthly_salary ? Number(form.monthly_salary) : null,
        daily_working_hours: Number(form.daily_working_hours) || 8,
        is_active: true,
        created_at: now,
        updated_at: now,
      })
      setSending(false)
      toast.success('Staff member added (demo mode — no WhatsApp sent)')
      onClose()
      return
    }

    const response = await staffAdmin({
      action: 'invite',
      full_name: form.full_name.trim(),
      phone: normalizePhone(form.phone) ?? form.phone,
      email: form.email.trim() || null,
      role: form.role,
      specialty: form.specialty.trim() || null,
      monthly_salary: form.monthly_salary ? Number(form.monthly_salary) : null,
      daily_working_hours: Number(form.daily_working_hours) || 8,
      password: form.password || null,
      send_whatsapp: sendWhatsApp,
    })
    setSending(false)
    if (!response.ok || !response.temp_password) {
      setErrors({ submit: response.error ?? 'Could not create the staff member' })
      return
    }
    await refresh()
    setResult({
      password: response.temp_password,
      whatsappSent: !!response.whatsapp_sent,
      whatsappError: response.whatsapp_error,
    })
  }

  if (result) {
    return (
      <CredentialsModal
        title={`${form.full_name.trim()} invited`}
        password={result.password}
        whatsappSent={result.whatsappSent}
        whatsappError={result.whatsappError}
        onClose={onClose}
      />
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-900">Add Staff Member</h2>
          <button onClick={onClose} aria-label="Close dialog" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100">✕</button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {errors.submit && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <p className="text-xs text-red-600">{errors.submit}</p>
            </div>
          )}
          <div>
            <label htmlFor="invite-name" className={labelClass}>Full Name *</label>
            <input id="invite-name" className={fieldClass} value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} placeholder="Dr. Priya Sharma" />
            {errors.full_name && <p className="text-xs text-red-500 mt-1">{errors.full_name}</p>}
          </div>
          <div>
            <label htmlFor="invite-phone" className={labelClass}>WhatsApp Number *</label>
            <input id="invite-phone" className={fieldClass} value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="9876543210" />
            {errors.phone && <p className="text-xs text-red-500 mt-1">{errors.phone}</p>}
            <p className="text-xs text-gray-400 mt-1">Login credentials are sent to this number. It is also their login ID.</p>
          </div>
          <div>
            <label htmlFor="invite-email" className={labelClass}>Email (optional)</label>
            <input id="invite-email" type="email" className={fieldClass} value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="priya@rehabme.com" />
            {errors.email && <p className="text-xs text-red-500 mt-1">{errors.email}</p>}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="invite-role" className={labelClass}>Role</label>
              <select id="invite-role" className={fieldClass} value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as UserRole }))}>
                <option value="therapist">Therapist</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            <div>
              <label htmlFor="invite-specialty" className={labelClass}>Specialty</label>
              <input id="invite-specialty" className={fieldClass} value={form.specialty} onChange={e => setForm(f => ({ ...f, specialty: e.target.value }))} placeholder="Physiotherapy" />
            </div>
            <div>
              <label htmlFor="invite-salary" className={labelClass}>Monthly Salary (₹)</label>
              <input id="invite-salary" type="number" min="0" step="1" className={fieldClass} value={form.monthly_salary} onChange={e => setForm(f => ({ ...f, monthly_salary: e.target.value }))} placeholder="e.g. 25000" />
            </div>
            <div>
              <label htmlFor="invite-hours" className={labelClass}>Working Hours / Day</label>
              <input id="invite-hours" type="number" min="1" max="16" step="0.5" className={fieldClass} value={form.daily_working_hours} onChange={e => setForm(f => ({ ...f, daily_working_hours: e.target.value }))} />
              <p className="text-xs text-gray-400 mt-1">Used to work out the monthly payout from attendance</p>
            </div>
          </div>
          <div>
            <label htmlFor="invite-password" className={labelClass}>Password (optional)</label>
            <input id="invite-password" type="text" autoComplete="off" className={fieldClass} value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} placeholder="Leave empty to auto-generate" />
            {errors.password && <p className="text-xs text-red-500 mt-1">{errors.password}</p>}
            <p className="text-xs text-gray-400 mt-1">Auto-generated passwords must be changed at first login; a password you set here is final.</p>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={sendWhatsApp} onChange={e => setSendWhatsApp(e.target.checked)} className="rounded border-gray-300 accent-[#3d9cd6]" />
            <span className="text-sm text-gray-700">Send credentials via WhatsApp</span>
          </label>
        </div>
        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={sending} icon={<Send size={14} />} onClick={handleInvite}>
            Create Account
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Shows a freshly generated temporary password + WhatsApp delivery status. */
function CredentialsModal({ title, password, whatsappSent, whatsappError, onClose }: {
  title: string
  password: string
  whatsappSent: boolean
  whatsappError?: string
  onClose: () => void
}) {
  const toast = useToast()
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-xl p-6">
        <div className="flex flex-col items-center text-center">
          <div className={`p-3 rounded-full mb-3 ${whatsappSent ? 'bg-green-50' : 'bg-amber-50'}`}>
            {whatsappSent ? <CheckCircle size={22} className="text-green-500" /> : <MessageCircle size={22} className="text-amber-500" />}
          </div>
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <p className="text-sm text-gray-500 mt-1">
            {whatsappSent
              ? 'The credentials were sent via WhatsApp.'
              : `WhatsApp message was NOT sent${whatsappError ? ` (${whatsappError})` : ''}. Share the temporary password manually:`}
          </p>
          <div className="mt-4 w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3">
            <p className="text-xs text-gray-500 mb-1">Temporary password</p>
            <p className="font-mono text-lg font-bold text-gray-900 tracking-wide">{password}</p>
          </div>
          <p className="text-xs text-gray-400 mt-2">Auto-generated passwords must be changed at first login.</p>
          <div className="flex gap-2 mt-5">
            <Button
              variant="outline"
              onClick={() => { void navigator.clipboard.writeText(password); toast.success('Password copied') }}
            >
              Copy password
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

interface ResetPasswordModalProps {
  member: StaffProfile
  onClose: () => void
  onDone: (result: { name: string; password: string; whatsappSent: boolean; whatsappError?: string }) => Promise<void>
}

function ResetPasswordModal({ member, onClose, onDone }: ResetPasswordModalProps) {
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [sendWhatsApp, setSendWhatsApp] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleReset = async () => {
    if (password && password.length < 8) {
      setError('At least 8 characters, or leave empty to auto-generate')
      return
    }
    setSaving(true)
    setError('')
    const result = await staffAdmin({
      action: 'reset_password',
      profile_id: member.id,
      password: password || null,
      send_whatsapp: sendWhatsApp,
    })
    setSaving(false)
    if (!result.ok || !result.temp_password) {
      toast.error(result.error ?? 'Could not reset the password')
      return
    }
    await onDone({
      name: member.full_name,
      password: result.temp_password,
      whatsappSent: !!result.whatsapp_sent,
      whatsappError: result.whatsapp_error,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-900">Reset Password — {member.full_name}</h2>
          <button onClick={onClose} aria-label="Close dialog" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100">✕</button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <p className="text-xs text-red-600">{error}</p>
            </div>
          )}
          <div>
            <label htmlFor="reset-password" className={labelClass}>New Password (optional)</label>
            <input id="reset-password" type="text" autoComplete="off" className={fieldClass} value={password} onChange={e => setPassword(e.target.value)} placeholder="Leave empty to auto-generate" />
            <p className="text-xs text-gray-400 mt-1">Auto-generated passwords must be changed at next login; a password you set here is final.</p>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={sendWhatsApp} onChange={e => setSendWhatsApp(e.target.checked)} className="rounded border-gray-300 accent-[#3d9cd6]" />
            <span className="text-sm text-gray-700">Send new credentials via WhatsApp</span>
          </label>
        </div>
        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={saving} icon={<KeyRound size={14} />} onClick={handleReset}>
            Reset Password
          </Button>
        </div>
      </div>
    </div>
  )
}

interface EditStaffModalProps {
  member: StaffProfile
  onClose: () => void
  updateStaff: (member: StaffProfile) => Promise<StaffProfile | null>
  onToggleActive: (member: StaffProfile) => Promise<void>
}

function EditStaffModal({ member, onClose, updateStaff, onToggleActive }: EditStaffModalProps) {
  const toast = useToast()
  const [form, setForm] = useState({
    full_name: member.full_name,
    phone: member.phone ?? '',
    email: member.email ?? '',
    specialty: member.specialty ?? '',
    monthly_salary: member.monthly_salary != null ? String(member.monthly_salary) : '',
    daily_working_hours: member.daily_working_hours != null ? String(member.daily_working_hours) : '8',
    role: member.role,
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!form.full_name.trim()) return
    const newPhone = form.phone.trim() ? normalizePhone(form.phone) : null
    if (form.phone.trim() && !newPhone) {
      setError('Enter a valid mobile number, e.g. 9876543210')
      return
    }
    setSaving(true)
    setError('')

    // The phone is the login identity — in live mode it must change on the
    // auth account too, which only the server can do
    const phoneChanged = (newPhone ?? '') !== (member.phone ?? '')
    if (phoneChanged && newPhone && isSupabaseConfigured) {
      const phoneResult = await staffAdmin({ action: 'update_phone', profile_id: member.id, phone: newPhone })
      if (!phoneResult.ok) {
        setSaving(false)
        setError(phoneResult.error ?? 'Could not update the mobile number')
        return
      }
    }

    const result = await updateStaff({
      ...member,
      full_name: form.full_name.trim(),
      phone: newPhone ?? member.phone,
      email: form.email.trim() || undefined,
      specialty: form.specialty.trim() || undefined,
      role: form.role,
      monthly_salary: form.monthly_salary.trim() ? Number(form.monthly_salary) : null,
      daily_working_hours: Number(form.daily_working_hours) || 8,
      updated_at: new Date().toISOString(),
    })
    setSaving(false)
    if (result) {
      toast.success(phoneChanged ? 'Staff member updated — they now log in with the new number' : 'Staff member updated')
      onClose()
    } else {
      toast.error('Could not update the staff member')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-900">Edit Staff Member</h2>
          <button onClick={onClose} aria-label="Close dialog" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100">✕</button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <p className="text-xs text-red-600">{error}</p>
            </div>
          )}
          <div>
            <label htmlFor="edit-staff-name" className={labelClass}>Full Name</label>
            <input id="edit-staff-name" className={fieldClass} value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="edit-staff-phone" className={labelClass}>Mobile Number</label>
            <input id="edit-staff-phone" className={fieldClass} value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="9876543210" />
            <p className="text-xs text-gray-400 mt-1">This is their login ID — changing it changes how they sign in.</p>
          </div>
          <div>
            <label htmlFor="edit-staff-email" className={labelClass}>Email (optional)</label>
            <input id="edit-staff-email" type="email" className={fieldClass} value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-staff-role" className={labelClass}>Role</label>
              <select id="edit-staff-role" className={fieldClass} value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as UserRole }))}>
                <option value="therapist">Therapist</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-staff-specialty" className={labelClass}>Specialty</label>
              <input id="edit-staff-specialty" className={fieldClass} value={form.specialty} onChange={e => setForm(f => ({ ...f, specialty: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="edit-staff-salary" className={labelClass}>Monthly Salary (₹)</label>
              <input id="edit-staff-salary" type="number" min="0" step="1" className={fieldClass} value={form.monthly_salary} onChange={e => setForm(f => ({ ...f, monthly_salary: e.target.value }))} placeholder="e.g. 25000" />
            </div>
            <div>
              <label htmlFor="edit-staff-hours" className={labelClass}>Working Hours / Day</label>
              <input id="edit-staff-hours" type="number" min="1" max="16" step="0.5" className={fieldClass} value={form.daily_working_hours} onChange={e => setForm(f => ({ ...f, daily_working_hours: e.target.value }))} />
            </div>
          </div>
          <button
            onClick={() => { void onToggleActive(member); onClose() }}
            className={`w-full px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${member.is_active ? 'border-amber-200 text-amber-700 hover:bg-amber-50' : 'border-green-200 text-green-700 hover:bg-green-50'}`}
          >
            {member.is_active ? 'Deactivate account' : 'Reactivate account'}
          </button>
        </div>
        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={saving} onClick={handleSave}>Save Changes</Button>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// PAYROLL (admin)
// Payout is the salary scaled by hours actually worked against the hours
// expected for the month. Expected days exclude Sundays and holidays.
// ============================================================
function PayrollTab() {
  const { staff } = useStaffContext()
  const { attendance } = useAttendanceContext()
  const { holidays } = useHolidaysContext()
  const [month, setMonth] = useState(() => format(new Date(), 'yyyy-MM'))
  // Days: any punch on a day marks it present, hours ignored. Hours: pro-rata
  // on hours worked. The choice is remembered on this device.
  const [unit, setUnitState] = useState<PayBasis>(() => {
    try {
      return localStorage.getItem('rehabme_payroll_unit') === 'hours' ? 'hours' : 'days'
    } catch {
      return 'days'
    }
  })
  const setUnit = (u: PayBasis) => {
    setUnitState(u)
    try {
      localStorage.setItem('rehabme_payroll_unit', u)
    } catch {
      // Storage blocked (private window) — the toggle still works for this visit
    }
  }

  const monthDate = parseISO(`${month}-01T00:00:00`)
  const active = staff.filter(m => m.is_active)
  const rows = active.map(m => ({ member: m, calc: payoutFor(m, monthDate, attendance, holidays, unit) }))
  const columns = unit === 'days'
    ? ['Staff', 'Salary', 'Working Days', 'Present', 'Attendance', 'Payout']
    : ['Staff', 'Salary', 'Hours/Day', 'Expected', 'Worked', 'Attendance', 'Payout']
  const totalPayout = rows.reduce((sum, r) => sum + (r.calc.payout ?? 0), 0)
  const missingSalary = rows.filter(r => r.calc.payout === null).length
  const monthHolidays = holidays.filter(h => h.holiday_date.startsWith(month))
  const workingDays = rows[0]?.calc.workingDays ?? 0

  const toast = useToast()
  const [exporting, setExporting] = useState<'sheet' | 'pdf' | null>(null)
  const download = async (kind: 'sheet' | 'pdf') => {
    if (!month || rows.length === 0) {
      toast.error(!month ? 'Pick a month first' : 'No active staff to include')
      return
    }
    setExporting(kind)
    try {
      const { downloadPayrollSheet, downloadPayrollPdf } = await import('../../lib/payrollExport')
      const data = { month: monthDate, basis: unit, rows, holidays: monthHolidays }
      if (kind === 'sheet') downloadPayrollSheet(data)
      else downloadPayrollPdf(data)
    } catch (err) {
      console.error('Payroll export failed', err)
      toast.error('Could not create the download. Please try again.')
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className="space-y-5">
      <Card padding="none">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">Monthly Payout</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {workingDays} working days · {monthHolidays.length} holiday{monthHolidays.length === 1 ? '' : 's'} · Sundays off
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-gray-500">Pay by</span>
              <div className="flex bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Pay by">
                {(['days', 'hours'] as const).map(u => (
                  <button
                    key={u}
                    onClick={() => setUnit(u)}
                    aria-pressed={unit === u}
                    className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors ${unit === u ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="payroll-month" className="text-xs font-medium text-gray-500">Month</label>
              <input id="payroll-month" type="month" value={month} onChange={e => setMonth(e.target.value)} className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3d9cd6]" />
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                loading={exporting === 'sheet'}
                disabled={exporting !== null}
                icon={<FileSpreadsheet size={14} />}
                onClick={() => void download('sheet')}
                title="Excel / Google Sheets — this month's payout, with absent dates"
              >
                Sheet
              </Button>
              <Button
                variant="outline"
                size="sm"
                loading={exporting === 'pdf'}
                disabled={exporting !== null}
                icon={<FileDown size={14} />}
                onClick={() => void download('pdf')}
                title="Printable PDF — this month's payout, with absent dates"
              >
                PDF
              </Button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-100">
                {columns.map(h => (
                  <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.length === 0 ? (
                <tr><td colSpan={columns.length} className="px-5 py-10 text-center text-sm text-gray-500">No active staff</td></tr>
              ) : rows.map(({ member, calc }) => {
                const pct = Math.round(calc.ratio * 100)
                return (
                  <tr key={member.id}>
                    <td className="px-5 py-3.5">
                      <p className="text-sm font-medium text-gray-900">{member.full_name}</p>
                      {unit === 'hours' && <p className="text-xs text-gray-500">{calc.daysPresent} days present</p>}
                    </td>
                    <td className="px-5 py-3.5 text-sm text-gray-600">
                      {member.monthly_salary != null ? formatCurrency(Number(member.monthly_salary)) : <span className="text-amber-600 text-xs">not set</span>}
                    </td>
                    {unit === 'days' ? (
                      <>
                        <td className="px-5 py-3.5 text-sm text-gray-600">{calc.workingDays}</td>
                        <td className="px-5 py-3.5 text-sm font-medium text-gray-900">{calc.daysPresent}</td>
                      </>
                    ) : (
                      <>
                        <td className="px-5 py-3.5 text-sm text-gray-600">{Number(member.daily_working_hours ?? 8)}h</td>
                        <td className="px-5 py-3.5 text-sm text-gray-600">{calc.expectedHours}h</td>
                        <td className="px-5 py-3.5 text-sm font-medium text-gray-900">{calc.actualHours}h</td>
                      </>
                    )}
                    <td className="px-5 py-3.5">
                      <Badge variant={pct >= 95 ? 'success' : pct >= 75 ? 'warning' : 'danger'} size="sm">{pct}%</Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      {calc.payout != null
                        ? <span className="text-sm font-semibold text-gray-900">{formatCurrency(calc.payout)}</span>
                        : <span className="text-xs text-gray-400">—</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="bg-gray-50/70 border-t border-gray-100">
                  <td colSpan={columns.length - 1} className="px-5 py-3 text-xs font-semibold text-gray-600">
                    Total payout for {format(monthDate, 'MMMM yyyy')}
                    {missingSalary > 0 && <span className="font-normal text-amber-600"> · {missingSalary} without a salary set</span>}
                  </td>
                  <td className="px-5 py-3 text-sm font-bold text-gray-900">{formatCurrency(totalPayout)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p className="px-5 py-3 text-xs text-gray-400 border-t border-gray-100">
          {unit === 'days'
            ? 'Any punch on a day marks it present — hours are not counted. Payout = salary x (days present / working days).'
            : 'Payout = salary x (hours worked / hours expected).'}{' '}
          Over 100% means overtime — adjust manually when paying.
        </p>
      </Card>

      <HolidayManager month={month} />
    </div>
  )
}

// ============================================================
// HOLIDAY CALENDAR (admin)
// Only India's fixed national days are seeded; festival and regional
// dates move every year, so the admin adds those.
// ============================================================
function HolidayManager({ month }: { month: string }) {
  const { holidays, addHoliday, deleteHoliday } = useHolidaysContext()
  const toast = useToast()
  const [date, setDate] = useState('')
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Holiday | null>(null)

  const year = month.slice(0, 4)
  const yearHolidays = holidays.filter(h => h.holiday_date.startsWith(year))

  const add = async () => {
    if (!date || !name.trim()) {
      toast.error('Pick a date and name the holiday')
      return
    }
    setSaving(true)
    const created = await addHoliday({
      id: crypto.randomUUID(),
      holiday_date: date,
      name: name.trim(),
      is_national: false,
      created_at: new Date().toISOString(),
    })
    setSaving(false)
    if (!created) {
      toast.error('Could not add it — that date may already be a holiday')
      return
    }
    toast.success(`${name.trim()} added — it no longer counts as a working day`)
    setDate('')
    setName('')
  }

  return (
    <Card padding="none">
      <div className="px-5 py-4 border-b border-gray-100">
        <div className="flex items-center gap-2">
          <CalendarOff size={15} className="text-[#3d9cd6]" />
          <h3 className="text-sm font-semibold text-gray-900">Holiday Calendar {year}</h3>
        </div>
        <p className="text-xs text-gray-500 mt-1">
          Republic Day, Independence Day and Gandhi Jayanti are already in — add Diwali, Holi, Eid and any
          regional or clinic closures, since those dates move each year. Holidays are excluded from expected working days.
        </p>
      </div>

      <div className="px-5 py-4 border-b border-gray-100 flex flex-col sm:flex-row gap-2">
        <input
          type="date"
          aria-label="Holiday date"
          value={date}
          onChange={e => setDate(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3d9cd6]"
        />
        <input
          aria-label="Holiday name"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="e.g. Diwali"
          className="flex-1 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3d9cd6]"
        />
        <Button loading={saving} icon={<Plus size={14} />} onClick={add}>Add Holiday</Button>
      </div>

      {yearHolidays.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-gray-500">No holidays recorded for {year}</div>
      ) : (
        <div className="divide-y divide-gray-50">
          {yearHolidays.map(h => (
            <div key={h.id} className="px-5 py-3 flex items-center gap-3">
              <div className="w-24 flex-shrink-0">
                <p className="text-sm font-medium text-gray-900">{format(parseISO(h.holiday_date), 'MMM d')}</p>
                <p className="text-xs text-gray-500">{format(parseISO(h.holiday_date), 'EEE')}</p>
              </div>
              <p className="flex-1 text-sm text-gray-700">{h.name}</p>
              {h.is_national && <Badge variant="info" size="sm">National</Badge>}
              <button
                onClick={() => setRemoveTarget(h)}
                aria-label={`Remove ${h.name}`}
                className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!removeTarget}
        title="Remove this holiday?"
        message={removeTarget ? `${removeTarget.name} on ${format(parseISO(removeTarget.holiday_date), 'MMM d, yyyy')} will count as a working day again.` : ''}
        confirmLabel="Remove"
        onConfirm={() => {
          if (removeTarget) void deleteHoliday(removeTarget.id).then(ok => {
            if (ok) toast.success('Holiday removed')
            else toast.error('Could not remove the holiday')
          })
          setRemoveTarget(null)
        }}
        onCancel={() => setRemoveTarget(null)}
      />
    </Card>
  )
}

// ============================================================
// ATTENDANCE (admin)
// ============================================================
function AttendanceTab({ isAdmin }: { isAdmin: boolean }) {
  const { attendance, loading } = useAttendanceContext()
  const { staff } = useStaffContext()
  const { holidays } = useHolidaysContext()
  const { profile } = useAuth()
  const toast = useToast()
  const [from, setFrom] = useState(() => format(startOfMonth(new Date()), 'yyyy-MM-dd'))
  const [to, setTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [staffFilter, setStaffFilter] = useState('')
  const [exporting, setExporting] = useState<'sheet' | 'pdf' | null>(null)
  const [showRegularize, setShowRegularize] = useState(false)

  // Therapists see only their own punches (the database enforces this too);
  // admins see the whole clinic, optionally narrowed to one person.
  const visible = isAdmin
    ? attendance.filter(a => !staffFilter || a.profile_id === staffFilter)
    : attendance.filter(a => a.profile_id === profile?.id)
  const [start, end] = from <= to ? [from, to] : [to, from]
  const filtered = visible.filter(a => {
    const day = dayKey(a.check_in_at)
    return (!start || day >= start) && (!end || day <= end)
  })

  const staffOptions = staff.slice().sort((a, b) => a.full_name.localeCompare(b.full_name))
  const selectedStaff = staff.find(m => m.id === staffFilter)
  const scope = !isAdmin ? profile?.full_name ?? 'My attendance' : selectedStaff?.full_name ?? 'All staff'

  const setRange = (monthsBack: number) => {
    const month = subMonths(new Date(), monthsBack)
    setFrom(format(startOfMonth(month), 'yyyy-MM-dd'))
    setTo(format(monthsBack === 0 ? new Date() : endOfMonth(month), 'yyyy-MM-dd'))
  }

  const download = async (kind: 'sheet' | 'pdf') => {
    if (!start || !end) {
      toast.error('Pick a From and To date first')
      return
    }
    setExporting(kind)
    try {
      const { downloadAttendanceSheet, downloadAttendancePdf } = await import('../../lib/attendanceExport')
      // Everyone in scope gets a row, so a person with no punches shows as absent
      const asPerson = (m: StaffProfile) => ({ id: m.id, name: m.full_name, dailyHours: m.daily_working_hours ?? undefined })
      const people = !isAdmin
        ? profile ? [asPerson(profile)] : []
        : selectedStaff
          ? [asPerson(selectedStaff)]
          : staff.filter(m => m.is_active).map(asPerson)
      const report = buildAttendanceReport({ attendance: visible, people, from: start, to: end, holidays })
      if (kind === 'sheet') downloadAttendanceSheet(report, { scope })
      else downloadAttendancePdf(report, { scope })
    } catch (err) {
      console.error('Attendance export failed', err)
      toast.error('Could not create the download. Please try again.')
    } finally {
      setExporting(null)
    }
  }

  // A single stretch longer than this is almost certainly a missed punch-out
  const SUSPECT_MINUTES = 16 * 60

  // Group by calendar day (newest first), then by staff member within the day
  const days = Object.entries(
    filtered.reduce<Record<string, Attendance[]>>((acc, a) => {
      ;(acc[dayKey(a.check_in_at)] ||= []).push(a)
      return acc
    }, {})
  ).sort(([a], [b]) => b.localeCompare(a))

  const filterClass = 'px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3d9cd6]'

  return (
    <div className="space-y-5">
    {isAdmin ? <RegularizationQueue /> : <MyRequestsPanel onRaise={() => setShowRegularize(true)} />}
    <Card padding="none">
      <div className="px-5 py-4 border-b border-gray-100 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">{isAdmin ? 'Staff Attendance' : 'My Punch History'}</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {isAdmin
                ? 'Daily totals across all punches — GPS check-ins plus approved regularizations'
                : 'Your check-ins and check-outs, with hours totalled per day'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={exporting === 'sheet'}
              disabled={exporting !== null}
              icon={<FileSpreadsheet size={14} />}
              onClick={() => void download('sheet')}
              title="Excel / Google Sheets — summary, day-by-day register and every punch"
            >
              Sheet
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={exporting === 'pdf'}
              disabled={exporting !== null}
              icon={<FileDown size={14} />}
              onClick={() => void download('pdf')}
              title="Printable PDF — summary, register and daily log"
            >
              PDF
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <label htmlFor="attendance-from" className="text-xs font-medium text-gray-500">From</label>
          <input id="attendance-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={filterClass} />
          <label htmlFor="attendance-to" className="text-xs font-medium text-gray-500">To</label>
          <input id="attendance-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={filterClass} />
          <button onClick={() => setRange(0)} className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-gray-600 hover:bg-gray-100">This month</button>
          <button onClick={() => setRange(1)} className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-gray-600 hover:bg-gray-100">Last month</button>
          {isAdmin && (
            <select aria-label="Staff member" value={staffFilter} onChange={e => setStaffFilter(e.target.value)} className={`${filterClass} sm:ml-auto`}>
              <option value="">All staff</option>
              {staffOptions.map(m => (
                <option key={m.id} value={m.id}>{m.full_name}{m.is_active ? '' : ' (inactive)'}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {days.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-gray-500">
          {loading
            ? 'Loading attendance…'
            : visible.length > 0
              ? 'No punches in this date range'
              : isAdmin
                ? 'No attendance records yet — staff check in from the button in the header'
                : 'No punches recorded yet — use the Check In button in the header'}
        </div>
      ) : (
        <div className="divide-y divide-gray-100">
          {days.map(([day, dayEntries]) => {
            const dayTotal = dayEntries.reduce((sum, a) => sum + punchMinutes(a), 0)
            const onDuty = dayEntries.filter(a => !a.check_out_at).length
            // One block per staff member, so their punches and total sit together
            const staffGroups = Object.entries(
              dayEntries.reduce<Record<string, Attendance[]>>((acc, a) => {
                ;(acc[a.profile?.full_name ?? 'Unknown'] ||= []).push(a)
                return acc
              }, {})
            ).sort(([a], [b]) => a.localeCompare(b))

            return (
              <div key={day}>
                {/* Day header — total hours for everyone that day */}
                <div className="px-5 py-2.5 bg-gray-50/80 flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-gray-700">
                    {format(parseISO(`${day}T00:00:00`), 'EEEE, MMM d, yyyy')}
                    <span className="font-normal text-gray-400"> · {staffGroups.length} staff</span>
                  </p>
                  <div className="flex items-center gap-2">
                    {onDuty > 0 && (
                      <span className="text-xs text-green-600">{onDuty} still on duty</span>
                    )}
                    <Badge variant="primary" size="sm">Day total {formatMinutes(dayTotal)}</Badge>
                  </div>
                </div>

                {staffGroups.map(([name, entries]) => {
                  const staffTotal = entries.reduce((sum, a) => sum + punchMinutes(a), 0)
                  const suspect = entries.some(a => punchMinutes(a) > SUSPECT_MINUTES)
                  return (
                    <div key={`${day}-${name}`} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="sm:w-40 flex-shrink-0">
                        <p className="text-sm font-medium text-gray-900">{name}</p>
                        <p className="text-xs text-gray-500">
                          {entries.length} punch{entries.length === 1 ? '' : 'es'}
                        </p>
                      </div>

                      {/* Each punch pair for this person on this day */}
                      <div className="flex-1 flex flex-wrap gap-2">
                        {entries
                          .slice()
                          .sort((a, b) => a.check_in_at.localeCompare(b.check_in_at))
                          .map(a => (
                            <div
                              key={a.id}
                              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                                !a.check_out_at
                                  ? 'border-green-200 bg-green-50'
                                  : punchMinutes(a) > SUSPECT_MINUTES
                                    ? 'border-amber-200 bg-amber-50'
                                    : 'border-gray-200 bg-white'
                              }`}
                            >
                              <span className="text-gray-700">
                                {format(parseISO(a.check_in_at), 'h:mm a')}
                                {' – '}
                                {a.check_out_at ? format(parseISO(a.check_out_at), 'h:mm a') : 'on duty'}
                              </span>
                              {a.check_out_at && (
                                <span className="font-medium text-gray-500">{formatMinutes(punchMinutes(a))}</span>
                              )}
                              {a.lat != null && a.lng != null ? (
                                <a
                                  href={`https://maps.google.com/?q=${a.lat},${a.lng}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Check-in location"
                                  className="text-[#3d9cd6] hover:underline inline-flex items-center gap-0.5"
                                >
                                  <MapPin size={10} />
                                  <ExternalLink size={9} />
                                </a>
                              ) : (
                                <span className="text-[10px] uppercase tracking-wide text-[#3d9cd6]" title="Added by an approved regularization request">reg</span>
                              )}
                            </div>
                          ))}
                      </div>

                      {/* This staff member's total for the day */}
                      <div className="sm:w-28 flex-shrink-0 sm:text-right">
                        <p className="text-sm font-semibold text-gray-900">{formatMinutes(staffTotal)}</p>
                        {suspect && (
                          <p className="text-xs text-amber-600" title="A punch longer than 16 hours — likely a missed punch out">
                            check punches
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
    </Card>
    {showRegularize && <RegularizeAttendanceModal onClose={() => setShowRegularize(false)} />}
    </div>
  )
}

// ============================================================
// MY REGULARIZATION REQUESTS (therapist view)
// ============================================================
function MyRequestsPanel({ onRaise }: { onRaise: () => void }) {
  const { requests } = useAttendanceRequestsContext()
  const { profile } = useAuth()
  const mine = requests.filter(r => r.profile_id === profile?.id)
  const pending = mine.filter(r => r.status === 'pending').length

  return (
    <Card padding="none">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">My Regularization Requests</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {pending > 0 ? `${pending} waiting for admin approval` : 'Missed a punch? Raise a request for admin approval'}
          </p>
        </div>
        <Button variant="outline" icon={<ClockAlert size={14} />} onClick={onRaise}>
          Request
        </Button>
      </div>
      {mine.length === 0 ? (
        <div className="px-5 py-6 text-center text-sm text-gray-500">No requests raised yet</div>
      ) : (
        <div className="divide-y divide-gray-50">
          {mine.slice(0, 8).map(r => (
            <div key={r.id} className="px-5 py-3 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-800">
                  {format(parseISO(r.request_date), 'MMM d, yyyy')} —{' '}
                  {r.type === 'both' ? 'punch in & out' : r.type === 'check_in' ? 'punch in' : 'punch out'}
                </p>
                <p className="text-xs text-gray-500 italic truncate">"{r.reason}"</p>
              </div>
              <Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'warning'} size="sm">
                {r.status}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ============================================================
// ATTENDANCE REGULARIZATION QUEUE (admin)
// Staff raise requests for missed punches; approving one writes the
// attendance record via a database trigger.
// ============================================================
function RegularizationQueue() {
  const { requests, updateRequest } = useAttendanceRequestsContext()
  const { profile } = useAuth()
  const toast = useToast()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  const pending = requests.filter(r => r.status === 'pending')
  const reviewed = requests.filter(r => r.status !== 'pending').slice(0, 10)

  const describe = (r: AttendanceRequest) => {
    const times: string[] = []
    if (r.requested_check_in_at) times.push(`in ${format(parseISO(r.requested_check_in_at), 'h:mm a')}`)
    if (r.requested_check_out_at) times.push(`out ${format(parseISO(r.requested_check_out_at), 'h:mm a')}`)
    return times.join(' · ')
  }

  const decide = async (r: AttendanceRequest, status: 'approved' | 'rejected') => {
    setBusyId(r.id)
    const saved = await updateRequest({
      ...r,
      status,
      reviewed_by: profile?.id ?? null,
      reviewed_at: new Date().toISOString(),
    })
    setBusyId(null)
    if (!saved) {
      toast.error(`Could not ${status === 'approved' ? 'approve' : 'reject'} the request`)
      return
    }
    toast.success(
      status === 'approved'
        ? `Approved — ${r.profile?.full_name ?? 'staff'}'s attendance updated`
        : `Request from ${r.profile?.full_name ?? 'staff'} rejected`
    )
  }

  return (
    <Card padding="none">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Regularization Requests</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {pending.length > 0
              ? `${pending.length} awaiting your review`
              : 'Staff requests for missed punch in/out appear here'}
          </p>
        </div>
        {pending.length > 0 && <Badge variant="warning" dot>{pending.length} pending</Badge>}
      </div>

      {pending.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-gray-500">No pending requests</div>
      ) : (
        <div className="divide-y divide-gray-50">
          {pending.map(r => (
            <div key={r.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900">
                  {r.profile?.full_name ?? 'Staff'}
                  <span className="text-gray-400 font-normal"> · {format(parseISO(r.request_date), 'MMM d, yyyy')}</span>
                </p>
                <p className="text-xs text-gray-600 mt-0.5">
                  {r.type === 'both' ? 'Missed punch in & out' : r.type === 'check_in' ? 'Missed punch in' : 'Missed punch out'}
                  {describe(r) ? ` — ${describe(r)}` : ''}
                </p>
                <p className="text-xs text-gray-500 mt-1 italic">"{r.reason}"</p>
              </div>
              <div className="flex gap-2 flex-shrink-0">
                <button
                  onClick={() => void decide(r, 'rejected')}
                  disabled={busyId === r.id}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 disabled:opacity-60"
                >
                  Reject
                </button>
                <button
                  onClick={() => void decide(r, 'approved')}
                  disabled={busyId === r.id}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-green-600 hover:bg-green-700 disabled:opacity-60"
                >
                  {busyId === r.id ? 'Saving…' : 'Approve'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {reviewed.length > 0 && (
        <div className="border-t border-gray-100">
          <button
            onClick={() => setShowHistory(h => !h)}
            className="w-full px-5 py-2.5 text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-50 text-left"
          >
            {showHistory ? 'Hide' : 'Show'} recently reviewed ({reviewed.length})
          </button>
          {showHistory && (
            <div className="divide-y divide-gray-50">
              {reviewed.map(r => (
                <div key={r.id} className="px-5 py-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-700">
                      {r.profile?.full_name ?? 'Staff'} · {format(parseISO(r.request_date), 'MMM d')}
                      {describe(r) ? ` — ${describe(r)}` : ''}
                    </p>
                    {r.reviewer?.full_name && (
                      <p className="text-xs text-gray-400 mt-0.5">by {r.reviewer.full_name}</p>
                    )}
                  </div>
                  <Badge variant={r.status === 'approved' ? 'success' : 'danger'} size="sm">{r.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

// ============================================================
// CLINIC SETTINGS (admin)
// ============================================================
function ClinicTab() {
  const { settings, loading, save } = useClinicSettings()
  const toast = useToast()
  const [form, setForm] = useState<Record<string, string> | null>(null)
  const [saving, setSaving] = useState(false)

  if (loading) return <Card><p className="text-sm text-gray-500 py-6 text-center">Loading clinic settings…</p></Card>
  if (!settings) return <Card><p className="text-sm text-gray-500 py-6 text-center">Could not load clinic settings — run migration 002 in the Supabase SQL editor.</p></Card>

  const current = form ?? {
    clinic_name: settings.clinic_name,
    clinic_phone: settings.clinic_phone ?? '',
    clinic_email: settings.clinic_email ?? '',
    clinic_address: settings.clinic_address ?? '',
    business_hours: settings.business_hours ?? '',
    tax_id: settings.tax_id ?? '',
  }

  const set = (key: string, value: string) => setForm({ ...current, [key]: value })

  const handleSave = async () => {
    setSaving(true)
    const ok = await save(current)
    setSaving(false)
    if (ok) {
      toast.success('Clinic settings saved')
    } else {
      toast.error('Could not save clinic settings')
    }
  }

  const fields = [
    { key: 'clinic_name', label: 'Clinic Name', full: true },
    { key: 'clinic_phone', label: 'Phone' },
    { key: 'clinic_email', label: 'Email' },
    { key: 'clinic_address', label: 'Address', full: true },
    { key: 'business_hours', label: 'Business Hours' },
    { key: 'tax_id', label: 'Tax ID' },
  ]

  return (
    <Card>
      <div className="flex items-center gap-2 mb-5">
        <Building2 size={16} className="text-[#3d9cd6]" />
        <h3 className="text-sm font-semibold text-gray-900">Clinic Information</h3>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
        {fields.map(f => (
          <div key={f.key} className={f.full ? 'sm:col-span-2' : ''}>
            <label htmlFor={`clinic-${f.key}`} className={labelClass}>{f.label}</label>
            <input id={`clinic-${f.key}`} className={fieldClass} value={current[f.key]} onChange={e => set(f.key, e.target.value)} />
          </div>
        ))}
      </div>
      <div className="mt-5 flex justify-end max-w-2xl">
        <Button loading={saving} onClick={handleSave}>Save Changes</Button>
      </div>
    </Card>
  )
}

/** Default session fee and the clinic UPI ID used for payment QR codes. */
function BillingSettingsCard() {
  const { billing, loading, save } = useBillingSettings()
  const toast = useToast()
  const [form, setForm] = useState<{ default_session_fee: string; upi_id: string; upi_payee_name: string } | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  if (loading) return <Card><p className="text-sm text-gray-500 py-6 text-center">Loading billing settings…</p></Card>
  if (!billing) return <Card><p className="text-sm text-gray-500 py-6 text-center">Could not load billing settings — run migration 016 in the Supabase SQL editor.</p></Card>

  const current = form ?? {
    default_session_fee: String(billing.default_session_fee ?? 0),
    upi_id: billing.upi_id ?? '',
    upi_payee_name: billing.upi_payee_name ?? '',
  }
  const set = (key: keyof typeof current, value: string) => { setForm({ ...current, [key]: value }); setError('') }

  const handleSave = async () => {
    const fee = Math.round(Number(current.default_session_fee || '0') * 100) / 100
    if (!Number.isFinite(fee) || fee < 0) {
      setError('Enter a valid default session fee')
      return
    }
    const upiId = current.upi_id.trim()
    if (upiId && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
      setError('UPI ID looks wrong — it should be like clinicname@okhdfcbank')
      return
    }
    setSaving(true)
    const ok = await save({ default_session_fee: fee, upi_id: upiId || null, upi_payee_name: current.upi_payee_name.trim() || null })
    setSaving(false)
    if (ok) {
      setForm(null)
      toast.success('Billing settings saved')
    } else {
      toast.error('Could not save billing settings')
    }
  }

  return (
    <Card>
      <div className="flex items-center gap-2 mb-1">
        <Wallet size={16} className="text-[#3d9cd6]" />
        <h3 className="text-sm font-semibold text-gray-900">Billing &amp; UPI</h3>
      </div>
      <p className="text-xs text-gray-500 mb-5">
        Walk-in sessions charge the patient's own fee, or this default. The UPI ID is used for the payment QR code.
      </p>
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4 max-w-2xl">
          <p className="text-xs text-red-600">{error}</p>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
        <div>
          <label htmlFor="billing-fee" className={labelClass}>Default Session Fee (₹)</label>
          <input id="billing-fee" type="number" min="0" step="0.01" className={fieldClass} value={current.default_session_fee} onChange={e => set('default_session_fee', e.target.value)} />
        </div>
        <div />
        <div>
          <label htmlFor="billing-upi" className={labelClass}>Clinic UPI ID</label>
          <input id="billing-upi" className={fieldClass} value={current.upi_id} onChange={e => set('upi_id', e.target.value)} placeholder="rehabme@okhdfcbank" />
        </div>
        <div>
          <label htmlFor="billing-payee" className={labelClass}>Payee Name (shown in UPI apps)</label>
          <input id="billing-payee" className={fieldClass} value={current.upi_payee_name} onChange={e => set('upi_payee_name', e.target.value)} placeholder="ReHABMe Physiotherapy" />
        </div>
      </div>
      <div className="mt-5 flex justify-end max-w-2xl">
        <Button loading={saving} onClick={handleSave}>Save Billing Settings</Button>
      </div>
    </Card>
  )
}

// ============================================================
// WHATSAPP (admin)
// ============================================================
function WhatsAppTab() {
  const { settings, loading, save } = useClinicSettings()
  const toast = useToast()
  const [form, setForm] = useState<Record<string, string> | null>(null)
  const [saving, setSaving] = useState(false)
  const [testTo, setTestTo] = useState('+91')
  const [testing, setTesting] = useState(false)

  if (loading) return <Card><p className="text-sm text-gray-500 py-6 text-center">Loading WhatsApp settings…</p></Card>
  if (!settings) return <Card><p className="text-sm text-gray-500 py-6 text-center">Could not load settings — run migration 002 in the Supabase SQL editor.</p></Card>

  const current = form ?? {
    whatsapp_phone_number_id: settings.whatsapp_phone_number_id ?? '',
    whatsapp_access_token: settings.whatsapp_access_token ?? '',
    whatsapp_template_invite: settings.whatsapp_template_invite || 'staff_invite',
    whatsapp_template_reminder: settings.whatsapp_template_reminder || 'appointment_reminder',
    whatsapp_template_receipt: settings.whatsapp_template_receipt || 'payment_receipt',
    whatsapp_template_session: settings.whatsapp_template_session || 'session_update',
  }
  const configured = !!current.whatsapp_phone_number_id && !!current.whatsapp_access_token

  const handleSave = async () => {
    setSaving(true)
    const ok = await save(current)
    setSaving(false)
    if (ok) {
      toast.success('WhatsApp settings saved')
    } else {
      toast.error('Could not save WhatsApp settings')
    }
  }

  const handleTest = async () => {
    setTesting(true)
    const result = await staffAdmin({ action: 'test_whatsapp', to: testTo.replace(/[\s-]/g, '') })
    setTesting(false)
    if (result.whatsapp_sent) {
      toast.success(`Test message sent to ${testTo}`)
    } else {
      toast.error(result.whatsapp_error ?? result.error ?? 'Test message failed')
    }
  }

  return (
    <div className="space-y-5 max-w-2xl">
      <Card>
        <div className="flex items-center gap-2 mb-1">
          <MessageCircle size={16} className="text-[#3d9cd6]" />
          <h3 className="text-sm font-semibold text-gray-900">WhatsApp Business Cloud API</h3>
          <Badge variant={configured ? 'success' : 'default'} dot size="sm">{configured ? 'Configured' : 'Not configured'}</Badge>
        </div>
        <p className="text-xs text-gray-500 mb-5">
          Staff invites and password resets are delivered from this number. Setup instructions:{' '}
          <a href="https://github.com/sraj9/ReHABMe/blob/main/docs/WHATSAPP_SETUP.md" target="_blank" rel="noreferrer" className="text-[#3d9cd6] hover:underline">WHATSAPP_SETUP.md</a>
        </p>
        <div className="space-y-4">
          <div>
            <label htmlFor="wa-phone-id" className={labelClass}>Phone Number ID</label>
            <input id="wa-phone-id" className={fieldClass} value={current.whatsapp_phone_number_id} onChange={e => setForm({ ...current, whatsapp_phone_number_id: e.target.value })} placeholder="e.g. 123456789012345" />
            <p className="text-xs text-gray-400 mt-1">From Meta for Developers → WhatsApp → API Setup (this is NOT the phone number itself)</p>
          </div>
          <div>
            <label htmlFor="wa-token" className={labelClass}>Permanent Access Token</label>
            <input id="wa-token" type="password" className={fieldClass} value={current.whatsapp_access_token} onChange={e => setForm({ ...current, whatsapp_access_token: e.target.value })} placeholder="EAAG…" />
            <p className="text-xs text-gray-400 mt-1">Stored server-side, only admins can read it</p>
          </div>
          <div>
            <label htmlFor="wa-template" className={labelClass}>Invite Template Name</label>
            <input id="wa-template" className={fieldClass} value={current.whatsapp_template_invite} onChange={e => setForm({ ...current, whatsapp_template_invite: e.target.value })} placeholder="staff_invite" />
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <Button loading={saving} onClick={handleSave}>Save WhatsApp Settings</Button>
        </div>
      </Card>

      <Card>
        <h3 className="text-sm font-semibold text-gray-900 mb-1">Send a test message</h3>
        <p className="text-xs text-gray-500 mb-4">Save the settings above first, then verify delivery to your own WhatsApp.</p>
        <div className="flex gap-2">
          <input
            aria-label="Test recipient phone number"
            className={`${fieldClass} flex-1`}
            value={testTo}
            onChange={e => setTestTo(e.target.value)}
            placeholder="9876543210"
          />
          <Button variant="outline" loading={testing} icon={<Send size={14} />} onClick={handleTest} disabled={!isSupabaseConfigured}>
            Send Test
          </Button>
        </div>
        {!isSupabaseConfigured && <p className="text-xs text-amber-600 mt-2">Available in live mode only</p>}
      </Card>

      <PatientMessagesCard
        settings={settings}
        current={current}
        onTemplateChange={(key, value) => setForm({ ...current, [key]: value })}
        onToggle={async (key, on) => {
          const ok = await save({ [key]: on ? new Date().toISOString() : null })
          if (ok) toast.success(on ? 'Turned on — applies to new activity from now' : 'Turned off')
          else toast.error('Could not update the setting')
        }}
        testTo={testTo}
        configured={configured}
      />

      <WhatsAppLogCard />
    </div>
  )
}

type PatientMessageKind = 'reminder' | 'receipt' | 'session'

const patientMessageTypes: {
  kind: PatientMessageKind
  title: string
  description: string
  sinceKey: 'whatsapp_reminders_since' | 'whatsapp_receipts_since' | 'whatsapp_sessions_since'
  templateKey: 'whatsapp_template_reminder' | 'whatsapp_template_receipt' | 'whatsapp_template_session'
}[] = [
  {
    kind: 'reminder',
    title: 'Appointment reminders',
    description: 'Sent about a day before each scheduled appointment (8 AM–9 PM only).',
    sinceKey: 'whatsapp_reminders_since',
    templateKey: 'whatsapp_template_reminder',
  },
  {
    kind: 'receipt',
    title: 'Payment receipts',
    description: 'Sent a few minutes after a payment is recorded, with the invoice balance.',
    sinceKey: 'whatsapp_receipts_since',
    templateKey: 'whatsapp_template_receipt',
  },
  {
    kind: 'session',
    title: 'Session / package updates',
    description: 'Sent a few minutes after a session is logged, with sessions used and remaining.',
    sinceKey: 'whatsapp_sessions_since',
    templateKey: 'whatsapp_template_session',
  },
]

/** Per-type on/off switches, template names and test sends for patient messages. */
function PatientMessagesCard({
  settings, current, onTemplateChange, onToggle, testTo, configured,
}: {
  settings: ClinicSettings
  current: Record<string, string>
  onTemplateChange: (key: string, value: string) => void
  onToggle: (key: string, on: boolean) => Promise<void>
  testTo: string
  configured: boolean
}) {
  const toast = useToast()
  const [testing, setTesting] = useState<PatientMessageKind | null>(null)
  const [toggling, setToggling] = useState<string | null>(null)

  const handleTest = async (kind: PatientMessageKind) => {
    setTesting(kind)
    const result = await whatsappNotify({ action: 'test', kind, to: testTo })
    setTesting(null)
    if (result.whatsapp_sent) toast.success(`Test message sent to ${testTo}`)
    else toast.error(result.whatsapp_error ?? result.error ?? 'Test message failed')
  }

  return (
    <Card>
      <h3 className="text-sm font-semibold text-gray-900 mb-1">Patient messages</h3>
      <p className="text-xs text-gray-500 mb-4">
        Each needs its own approved template in Meta (see WHATSAPP_SETUP.md). Save template name changes with
        the button above; tests go to the number in "Send a test message".
      </p>
      <div className="divide-y divide-gray-100">
        {patientMessageTypes.map(type => {
          const since = settings[type.sinceKey]
          return (
            <div key={type.kind} className="py-4 first:pt-0 last:pb-0 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-gray-900">{type.title}</p>
                  <p className="text-xs text-gray-500">{type.description}</p>
                  {since && <p className="text-xs text-green-600 mt-0.5">On since {format(parseISO(since), 'MMM d, yyyy h:mm a')}</p>}
                </div>
                <label className="flex items-center gap-2 flex-shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!since}
                    disabled={!configured || toggling === type.sinceKey}
                    onChange={async e => {
                      setToggling(type.sinceKey)
                      await onToggle(type.sinceKey, e.target.checked)
                      setToggling(null)
                    }}
                    className="rounded border-gray-300 accent-[#3d9cd6]"
                  />
                  <span className="text-sm text-gray-700">{since ? 'On' : 'Off'}</span>
                </label>
              </div>
              <div className="flex gap-2">
                <input
                  aria-label={`${type.title} template name`}
                  className={`${fieldClass} flex-1`}
                  value={current[type.templateKey]}
                  onChange={e => onTemplateChange(type.templateKey, e.target.value)}
                />
                <Button
                  variant="outline"
                  loading={testing === type.kind}
                  icon={<Send size={14} />}
                  onClick={() => handleTest(type.kind)}
                  disabled={!isSupabaseConfigured || !configured}
                >
                  Test
                </Button>
              </div>
            </div>
          )
        })}
      </div>
      {!configured && <p className="text-xs text-amber-600 mt-3">Save the Phone Number ID and token first</p>}
    </Card>
  )
}

const messageKindLabels: Record<WhatsAppMessage['kind'], string> = {
  reminder: 'Reminder', receipt: 'Receipt', session: 'Session', test: 'Test',
}

/** The latest patient messages and what happened to each. */
function WhatsAppLogCard() {
  const [messages, setMessages] = useState<WhatsAppMessage[] | null>(null)

  useEffect(() => {
    if (!isSupabaseConfigured) return
    void supabase
      .from('whatsapp_messages')
      .select('*, patient:patients(full_name)')
      .order('created_at', { ascending: false })
      .limit(25)
      .then(({ data }) => setMessages((data as WhatsAppMessage[] | null) ?? []))
  }, [])

  if (!isSupabaseConfigured) return null

  return (
    <Card padding="none">
      <div className="px-5 py-4 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-900">Recent patient messages</h3>
      </div>
      {messages === null ? (
        <p className="py-8 text-center text-sm text-gray-500">Loading…</p>
      ) : messages.length === 0 ? (
        <p className="py-8 text-center text-sm text-gray-500">No messages sent yet</p>
      ) : (
        <div className="divide-y divide-gray-50">
          {messages.map(m => (
            <div key={m.id} className="px-5 py-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-900">
                  <span className="font-medium">{messageKindLabels[m.kind]}</span>
                  {' — '}{m.patient?.full_name ?? m.to_phone ?? '—'}
                </p>
                <p className="text-xs text-gray-500 truncate" title={m.error ?? undefined}>
                  {format(parseISO(m.created_at), 'MMM d, h:mm a')}
                  {m.status !== 'sent' && m.error ? ` • ${m.error}` : ''}
                </p>
              </div>
              <Badge variant={m.status === 'sent' ? 'success' : m.status === 'failed' ? 'danger' : 'default'} size="sm">
                {m.status}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ============================================================
// SECURITY
// ============================================================
function SecurityTab() {
  const { changePassword } = useAuth()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Password must be at least 8 characters')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }
    setSaving(true)
    const { error: err } = await changePassword(password)
    setSaving(false)
    if (err) {
      setError(err.message)
      return
    }
    setPassword('')
    setConfirm('')
    toast.success('Password updated')
  }

  return (
    <Card className="max-w-md">
      <div className="flex items-center gap-2 mb-5">
        <KeyRound size={16} className="text-[#3d9cd6]" />
        <h3 className="text-sm font-semibold text-gray-900">Change Password</h3>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            <p className="text-xs text-red-600">{error}</p>
          </div>
        )}
        <div>
          <label htmlFor="security-new-password" className={labelClass}>New Password</label>
          <input id="security-new-password" type="password" autoComplete="new-password" className={fieldClass} value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        <div>
          <label htmlFor="security-confirm-password" className={labelClass}>Confirm New Password</label>
          <input id="security-confirm-password" type="password" autoComplete="new-password" className={fieldClass} value={confirm} onChange={e => setConfirm(e.target.value)} />
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>Update Password</Button>
        </div>
      </form>
      {!isSupabaseConfigured && (
        <p className="text-xs text-amber-600 mt-3">Demo mode: password changes are not persisted</p>
      )}
    </Card>
  )
}
