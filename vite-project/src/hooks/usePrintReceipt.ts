import { usePatientsContext } from '../context/PatientsContext'
import { useInvoicesContext } from '../context/InvoicesContext'
import { usePaymentsContext } from '../context/PaymentsContext'
import { useSessionsContext } from '../context/SessionsContext'
import { useToast } from '../context/ToastContext'
import { patientAccount } from '../lib/ledger'
import { printReceipt } from '../lib/receiptPrint'
import type { Payment } from '../lib/types'

/** Returns a function that prints a payment's receipt, with the account balance after it. */
export function usePrintReceipt() {
  const { patients } = usePatientsContext()
  const { invoices } = useInvoicesContext()
  const { payments } = usePaymentsContext()
  const { sessions } = useSessionsContext()
  const toast = useToast()

  return (payment: Payment) => {
    const patient = patients.find(p => p.id === payment.patient_id)
    // A just-recorded payment may not be in this render's list yet
    const allPayments = payments.some(p => p.id === payment.id) ? payments : [payment, ...payments]
    const balanceAfter = patient
      ? patientAccount(patient, invoices, allPayments, sessions).entries.find(e => e.payment?.id === payment.id)?.balance
      : undefined
    if (!printReceipt(payment, patient, balanceAfter)) {
      toast.error('Allow pop-ups for this site to print receipts')
    }
  }
}
