import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { CalendarCheck, Play } from 'lucide-react'
import Button from './ui/Button'
import { usePatientsContext } from '../context/PatientsContext'
import { usePackagesContext } from '../context/PackagesContext'
import { useSessionsContext } from '../context/SessionsContext'
import { useAppointmentsContext } from '../context/AppointmentsContext'
import { useStaffContext } from '../context/StaffContext'
import { useToast } from '../context/ToastContext'
import { useAuth } from '../hooks/useAuth'
import { useBillingSettings } from '../hooks/useBillingSettings'
import { useInvoicesContext } from '../context/InvoicesContext'
import { usePaymentsContext } from '../context/PaymentsContext'
import { patientAccount } from '../lib/ledger'
import { formatCurrency } from '../lib/format'
import { activePackageFor, sessionsRemaining } from '../lib/packages'
import { followUpBooking, formatSlot, hasBookingOn } from '../lib/scheduling'

interface StartSessionModalProps {
  onClose: () => void
  /** Preselect a patient (e.g. when opened from PatientDetail) */
  defaultPatientId?: string
}

export default function StartSessionModal({ onClose, defaultPatientId }: StartSessionModalProps) {
  const { patients } = usePatientsContext()
  const { packages } = usePackagesContext()
  const { sessions, addSession, deleteSession } = useSessionsContext()
  const { staff } = useStaffContext()
  const { appointments, addAppointment } = useAppointmentsContext()
  const { invoices } = useInvoicesContext()
  const { payments } = usePaymentsContext()
  const { billing } = useBillingSettings()
  const { profile } = useAuth()
  const toast = useToast()

  const [patientId, setPatientId] = useState(defaultPatientId ?? '')
  const [therapistId, setTherapistId] = useState(profile?.role === 'therapist' ? profile.id : '')
  const [notes, setNotes] = useState('')
  // null = the patient's own rate (or the clinic default); a string once staff edit it
  const [feeInput, setFeeInput] = useState<string | null>(null)
  // Follow-up is booked for the next working day at the same time (Sunday is off)
  const [bookFollowUp, setBookFollowUp] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const activePackage = patientId ? activePackageFor(patientId, packages, sessions) : undefined
  const remaining = activePackage ? sessionsRemaining(activePackage, sessions) : 0

  const selectedPatient = patients.find(p => p.id === patientId)
  const defaultFee = selectedPatient?.session_fee ?? billing?.default_session_fee ?? 0
  const feeText = feeInput ?? String(defaultFee)
  const fee = Math.round(parseFloat(feeText || '0') * 100) / 100
  const balance = selectedPatient ? patientAccount(selectedPatient, invoices, payments, sessions).balance : 0

  const followUp = followUpBooking(new Date(), appointments)
  const alreadyBooked = !!(patientId && followUp && hasBookingOn(patientId, followUp.date, appointments))

  // One session per patient per day (also enforced by the database)
  const todayKey = new Date().toDateString()
  const sessionToday = patientId
    ? sessions.find(s => s.patient_id === patientId && new Date(s.session_at).toDateString() === todayKey)
    : undefined

  const handleStart = async () => {
    if (!patientId) {
      setError('Select a patient')
      return
    }
    if (!activePackage && (!Number.isFinite(fee) || fee < 0)) {
      setError('Enter a valid session fee (0 for a free visit)')
      return
    }
    setSaving(true)
    setError('')
    const now = new Date().toISOString()
    const patient = patients.find(p => p.id === patientId)
    const therapist = staff.find(s => s.id === therapistId)

    const session = await addSession({
      id: crypto.randomUUID(),
      patient_id: patientId,
      package_id: activePackage?.id ?? null,
      // Package sessions are prepaid; walk-ins are charged to the patient's account
      fee: activePackage ? 0 : fee,
      therapist_id: therapistId || undefined,
      session_at: now,
      notes: notes.trim() || undefined,
      // Omitted when unknown so the database default (auth.uid()) applies
      ...(profile ? { created_by: profile.user_id } : {}),
      created_at: now,
      patient,
      package: activePackage,
      therapist,
    })
    setSaving(false)
    if (!session) {
      setError('Could not log the session — the patient may already have one today.')
      return
    }
    // Book the next visit so the patient leaves with a slot already held
    if (bookFollowUp && followUp && !alreadyBooked && patient) {
      const booked = await addAppointment({
        id: crypto.randomUUID(),
        patient_id: patientId,
        therapist_id: therapistId || '',
        appointment_date: followUp.date,
        appointment_time: followUp.time,
        duration_minutes: 30,
        type: 'follow_up',
        status: 'scheduled',
        reason: 'Auto-booked follow-up after session',
        created_at: now,
        updated_at: now,
        patient,
        therapist,
      })
      if (booked) {
        toast.success(
          `Follow-up booked — ${patient.full_name} on ${format(parseISO(followUp.date), 'EEE, MMM d')} at ${formatSlot(followUp.time)}`
        )
      } else {
        toast.error('Session logged, but the follow-up appointment could not be booked')
      }
    }

    const undo = {
      label: 'Undo',
      onClick: () => {
        void deleteSession(session.id).then(removed => {
          if (removed) toast.success('Session removed')
          else toast.error('Could not undo — the 1-minute window may have passed')
        })
      },
    }
    if (activePackage) {
      toast.success(
        `Session logged for ${patient?.full_name} — ${remaining - 1} of ${activePackage.total_sessions} left in ${activePackage.name}`,
        { action: undo, duration: 10000 }
      )
    } else {
      const after = Math.round((balance - fee) * 100) / 100
      toast.success(
        `Walk-in session logged for ${patient?.full_name}${fee > 0 ? ` — ${formatCurrency(fee)} charged, ${
          after < 0 ? `${formatCurrency(-after)} due` : `${formatCurrency(after)} advance left`
        }` : ''}`,
        { action: undo, duration: 10000 }
      )
    }
    onClose()
  }

  const fieldClass =
    'w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#3d9cd6] focus:border-transparent'
  const labelClass = 'block text-xs font-medium text-gray-700 mb-1'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-900">Start Session</h2>
          <button onClick={onClose} aria-label="Close dialog" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100">✕</button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <p className="text-xs text-red-600">{error}</p>
            </div>
          )}
          <div>
            <label htmlFor="session-patient" className={labelClass}>Patient *</label>
            <select id="session-patient" className={fieldClass} value={patientId} onChange={e => { setPatientId(e.target.value); setFeeInput(null); setError('') }}>
              <option value="">Select patient...</option>
              {patients.filter(p => p.is_active).map(p => (
                <option key={p.id} value={p.id}>{p.full_name}</option>
              ))}
            </select>
          </div>

          {patientId && sessionToday && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              <p className="text-sm font-medium text-red-700">Session already logged today</p>
              <p className="text-xs text-red-600 mt-0.5">
                Logged at {new Date(sessionToday.session_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                {sessionToday.therapist?.full_name ? ` by ${sessionToday.therapist.full_name}` : ''} — only one session per patient per day.
              </p>
            </div>
          )}

          {patientId && !sessionToday && (
            activePackage ? (
              <div className="bg-[#3d9cd6]/5 border border-[#3d9cd6]/20 rounded-xl px-4 py-3">
                <p className="text-sm font-semibold text-gray-900">{activePackage.name}</p>
                <div className="flex items-center gap-3 mt-2">
                  <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#3d9cd6] rounded-full"
                      style={{ width: `${((activePackage.total_sessions - remaining) / activePackage.total_sessions) * 100}%` }}
                    />
                  </div>
                  <p className="text-xs font-medium text-gray-600">{remaining} of {activePackage.total_sessions} left</p>
                </div>
                <p className="text-xs text-gray-500 mt-2">This session will use 1 from the package.</p>
              </div>
            ) : (
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 space-y-3">
                <div>
                  <p className="text-sm font-medium text-amber-800">No active package — walk-in session</p>
                  <p className="text-xs text-amber-700 mt-0.5">
                    The fee is charged to the patient's account. Balance now:{' '}
                    <strong>{balance < 0 ? `${formatCurrency(-balance)} due` : balance > 0 ? `${formatCurrency(balance)} advance` : 'settled'}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <label htmlFor="session-fee" className="text-xs font-medium text-amber-800 flex-shrink-0">Session fee (₹)</label>
                  <input
                    id="session-fee"
                    type="number"
                    min="0"
                    step="0.01"
                    className={`${fieldClass} bg-white`}
                    value={feeText}
                    onChange={e => setFeeInput(e.target.value)}
                  />
                </div>
              </div>
            )
          )}

          <div>
            <label htmlFor="session-therapist" className={labelClass}>Therapist</label>
            <select id="session-therapist" className={fieldClass} value={therapistId} onChange={e => setTherapistId(e.target.value)}>
              <option value="">Not specified</option>
              {staff.filter(s => s.is_active).map(s => (
                <option key={s.id} value={s.id}>{s.full_name}</option>
              ))}
            </select>
          </div>
          {patientId && !sessionToday && (
            <label className={`flex items-start gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer ${
              bookFollowUp && followUp && !alreadyBooked ? 'border-[#3d9cd6]/30 bg-[#3d9cd6]/5' : 'border-gray-200 bg-gray-50'
            }`}>
              <input
                type="checkbox"
                checked={bookFollowUp}
                disabled={!followUp || alreadyBooked}
                onChange={e => setBookFollowUp(e.target.checked)}
                className="mt-0.5 rounded border-gray-300 accent-[#3d9cd6]"
              />
              <span className="flex-1">
                <span className="flex items-center gap-1.5 text-sm font-medium text-gray-800">
                  <CalendarCheck size={14} className="text-[#3d9cd6]" />
                  Book next visit
                </span>
                <span className="block text-xs text-gray-500 mt-0.5">
                  {alreadyBooked
                    ? 'Already has an appointment that day — nothing will be booked'
                    : followUp
                      ? `${format(parseISO(followUp.date), 'EEEE, MMM d')} at ${formatSlot(followUp.time)}${new Date(followUp.date).getDay() === 1 ? ' (Sunday is week off)' : ''}`
                      : 'No free slot on the next working day'}
                </span>
              </span>
            </label>
          )}

          <div>
            <label htmlFor="session-notes" className={labelClass}>Notes</label>
            <input id="session-notes" className={fieldClass} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional remark for this visit…" />
          </div>
        </div>
        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={saving} disabled={!!sessionToday} icon={<Play size={14} />} onClick={handleStart}>
            Log Session
          </Button>
        </div>
      </div>
    </div>
  )
}
