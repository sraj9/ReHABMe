import { QRCodeSVG } from 'qrcode.react'
import { useBillingSettings } from '../hooks/useBillingSettings'
import { formatCurrency } from '../lib/format'

interface UpiQrPanelProps {
  /** Pre-fills the amount in the patient's UPI app; null lets them enter any amount */
  amount: number | null
  /** Shown to the patient in their UPI app, e.g. the patient's name */
  note: string
}

/** UPI QR code for the clinic's UPI ID. Staff confirm the amount once it arrives. */
export default function UpiQrPanel({ amount, note }: UpiQrPanelProps) {
  const { billing, loading } = useBillingSettings()

  if (loading) return null
  if (!billing?.upi_id) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
        <p className="text-xs text-amber-700">
          No clinic UPI ID set — an admin can add it in Settings → Clinic → Billing &amp; UPI to show a payment QR here.
        </p>
      </div>
    )
  }

  const params = new URLSearchParams({ pa: billing.upi_id, pn: billing.upi_payee_name || 'ReHABMe', cu: 'INR' })
  if (amount && amount > 0) params.set('am', amount.toFixed(2))
  if (note) params.set('tn', note.slice(0, 50))
  // URLSearchParams encodes spaces as '+', which some UPI apps show literally
  const upiUrl = `upi://pay?${params.toString().replaceAll('+', '%20')}`

  return (
    <div className="flex items-center gap-4 bg-gray-50 border border-gray-200 rounded-xl p-3">
      <div className="bg-white p-2 rounded-lg border border-gray-100 flex-shrink-0">
        <QRCodeSVG value={upiUrl} size={132} level="M" />
      </div>
      <div className="min-w-0 text-xs text-gray-600 space-y-1">
        <p className="text-sm font-semibold text-gray-900">Scan to pay with any UPI app</p>
        <p className="truncate">{billing.upi_payee_name || 'ReHABMe'} · {billing.upi_id}</p>
        <p className="font-medium text-gray-800">
          {amount && amount > 0 ? formatCurrency(amount, { maximumFractionDigits: 2 }) : 'Patient enters any amount'}
        </p>
        <p className="text-gray-500">Check the money has arrived, then confirm the amount received below.</p>
      </div>
    </div>
  )
}
