import { useState } from 'react'
import { CheckCircle } from 'lucide-react'
import Button from './ui/Button'
import UpiQrPanel from './UpiQrPanel'
import { usePatientsContext } from '../context/PatientsContext'
import { usePaymentsContext } from '../context/PaymentsContext'
import { useInvoicesContext } from '../context/InvoicesContext'
import { useSessionsContext } from '../context/SessionsContext'
import { useToast } from '../context/ToastContext'
import { useAuth } from '../hooks/useAuth'
import { usePrintReceipt } from '../hooks/usePrintReceipt'
import { patientAccount } from '../lib/ledger'
import { formatCurrency } from '../lib/format'
import type { PaymentMethod } from '../lib/types'

const methodLabels: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  other: 'Other',
}

interface ReceivePaymentModalProps {
  onClose: () => void
  defaultPatientId?: string
}

/**
 * Money into a patient's account — any amount. It settles what they owe for
 * sessions first; anything beyond that is kept as advance.
 */
export default function ReceivePaymentModal({ onClose, defaultPatientId }: ReceivePaymentModalProps) {
  const { patients } = usePatientsContext()
  const { payments, addPayment } = usePaymentsContext()
  const { invoices } = useInvoicesContext()
  const { sessions } = useSessionsContext()
  const { profile } = useAuth()
  const toast = useToast()
  const printReceipt = usePrintReceipt()

  const today = new Date().toISOString().split('T')[0]
  const [patientId, setPatientId] = useState(defaultPatientId ?? '')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('upi')
  const [paidAt, setPaidAt] = useState(today)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const patient = patients.find(p => p.id === patientId)
  const balance = patient ? patientAccount(patient, invoices, payments, sessions).balance : 0
  const value = Math.round(parseFloat(amount) * 100) / 100
  const validAmount = Number.isFinite(value) && value > 0

  const handleSave = async () => {
    if (!patient) {
      setError('Select a patient')
      return
    }
    if (!validAmount) {
      setError('Enter the amount received')
      return
    }
    setSaving(true)
    setError('')
    const now = new Date().toISOString()

    const payment = await addPayment({
      id: crypto.randomUUID(),
      // No invoice — goes into the patient's running account
      invoice_id: null,
      patient_id: patient.id,
      amount: value,
      method,
      paid_at: paidAt || today,
      notes: notes.trim() || undefined,
      received_by: profile?.id,
      created_at: now,
      patient,
      receiver: profile ?? undefined,
    })
    setSaving(false)
    if (!payment) {
      setError('Could not record the payment. Please try again.')
      return
    }
    const after = Math.round((balance + value) * 100) / 100
    toast.success(
      `${formatCurrency(value)} received from ${patient.full_name} — ${
        after < 0 ? `${formatCurrency(-after)} still due` : after > 0 ? `${formatCurrency(after)} advance` : 'account settled'
      }`,
      { action: { label: 'Print receipt', onClick: () => printReceipt(payment) }, duration: 10000 }
    )
    onClose()
  }

  const fieldClass =
    'w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#3d9cd6] focus:border-transparent'
  const labelClass = 'block text-xs font-medium text-gray-700 mb-1'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-xl max-h-[calc(100vh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-900">Receive Payment</h2>
          <button onClick={onClose} aria-label="Close dialog" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100">✕</button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <p className="text-xs text-red-600">{error}</p>
            </div>
          )}

          <div>
            <label htmlFor="receive-patient" className={labelClass}>Patient *</label>
            <select id="receive-patient" className={fieldClass} value={patientId} onChange={e => { setPatientId(e.target.value); setError('') }}>
              <option value="">Select patient...</option>
              {patients
                .filter(p => p.is_active || p.id === patientId)
                .slice()
                .sort((a, b) => a.full_name.localeCompare(b.full_name))
                .map(p => (
                  <option key={p.id} value={p.id}>{p.full_name}</option>
                ))}
            </select>
          </div>

          {patient && (
            <div className={`rounded-xl px-4 py-3 flex items-center justify-between ${balance < 0 ? 'bg-red-50' : 'bg-green-50'}`}>
              <div>
                <p className="text-xs text-gray-500">Account balance</p>
                <p className={`text-base font-bold ${balance < 0 ? 'text-red-700' : 'text-green-700'}`}>
                  {balance < 0 ? `${formatCurrency(-balance)} due` : balance > 0 ? `${formatCurrency(balance)} advance` : 'Settled'}
                </p>
              </div>
              {balance < 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(-balance))}
                  className="text-xs font-medium text-[#3d9cd6] hover:underline"
                >
                  Use {formatCurrency(-balance)}
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="receive-amount" className={labelClass}>Amount received (₹) *</label>
              <input id="receive-amount" type="number" min="0" step="0.01" className={fieldClass} value={amount} onChange={e => { setAmount(e.target.value); setError('') }} placeholder="Any amount" />
            </div>
            <div>
              <label htmlFor="receive-method" className={labelClass}>Method</label>
              <select id="receive-method" className={fieldClass} value={method} onChange={e => setMethod(e.target.value as PaymentMethod)}>
                {Object.entries(methodLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>

          {method === 'upi' && (
            <UpiQrPanel amount={validAmount ? value : null} note={patient ? `ReHABMe - ${patient.full_name}` : 'ReHABMe'} />
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="receive-date" className={labelClass}>Payment Date</label>
              <input id="receive-date" type="date" className={fieldClass} value={paidAt} onChange={e => setPaidAt(e.target.value)} />
            </div>
            <div>
              <label htmlFor="receive-notes" className={labelClass}>Notes</label>
              <input id="receive-notes" className={fieldClass} value={notes} onChange={e => setNotes(e.target.value)} placeholder="UPI ref no., remarks…" />
            </div>
          </div>
        </div>
        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={saving} icon={<CheckCircle size={14} />} onClick={handleSave}>
            {validAmount ? `Confirm ${formatCurrency(value)} received` : 'Confirm received'}
          </Button>
        </div>
      </div>
    </div>
  )
}
