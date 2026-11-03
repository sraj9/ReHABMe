import type { Invoice, Patient, PatientSession, Payment } from './types'

/** Payments that count toward totals — voided ("wrong entry") ones do not. */
export function effectivePayments(payments: Payment[]): Payment[] {
  return payments.filter(p => !p.voided)
}

export function paidForInvoice(invoiceId: string, payments: Payment[]): number {
  return effectivePayments(payments)
    .filter(p => p.invoice_id === invoiceId)
    .reduce((sum, p) => sum + p.amount, 0)
}

export function invoiceBalance(invoice: Invoice, payments: Payment[]): number {
  return Math.max(0, Math.round((invoice.total_amount - paidForInvoice(invoice.id, payments)) * 100) / 100)
}

const round2 = (n: number) => Math.round(n * 100) / 100

export interface AccountEntry {
  id: string
  kind: 'opening' | 'invoice' | 'session' | 'payment'
  /** YYYY-MM-DD or ISO timestamp — what the entry is dated */
  date: string
  description: string
  /** Signed: + money in (payments), − charges */
  amount: number
  /** false for voided payments: listed, but not in the balance */
  counted: boolean
  /** Account balance right after this entry */
  balance: number
  payment?: Payment
  session?: PatientSession
  invoice?: Invoice
}

export interface PatientAccount {
  /** Invoices issued + session fees (+ any opening charge) */
  charged: number
  /** Payments received (voided ones excluded) */
  received: number
  /** + advance held, − amount due */
  balance: number
  /** Oldest first, each with the running balance after it */
  entries: AccountEntry[]
}

/**
 * One running balance per patient:
 *   opening balance + payments − issued invoices − walk-in session fees.
 * Drafts are not yet owed, so they don't count; package sessions carry no fee
 * because the package invoice already charged for them.
 */
export function patientAccount(
  patient: Pick<Patient, 'id' | 'opening_balance' | 'created_at'>,
  invoices: Invoice[],
  payments: Payment[],
  sessions: PatientSession[]
): PatientAccount {
  const unsorted: Omit<AccountEntry, 'balance'>[] = []

  const opening = patient.opening_balance ?? 0
  if (opening !== 0) {
    unsorted.push({
      id: `opening-${patient.id}`,
      kind: 'opening',
      date: '0000-00-00',
      description: opening < 0 ? 'Opening balance (earlier visits)' : 'Opening balance (advance)',
      amount: opening,
      counted: true,
    })
  }
  for (const invoice of invoices) {
    if (invoice.patient_id !== patient.id || invoice.status === 'draft') continue
    unsorted.push({
      id: `invoice-${invoice.id}`,
      kind: 'invoice',
      date: invoice.issue_date,
      description: `Invoice ${invoice.invoice_number}`,
      amount: -invoice.total_amount,
      counted: true,
      invoice,
    })
  }
  for (const session of sessions) {
    if (session.patient_id !== patient.id || !session.fee) continue
    unsorted.push({
      id: `session-${session.id}`,
      kind: 'session',
      date: session.session_at,
      description: 'Walk-in session',
      amount: -session.fee,
      counted: true,
      session,
    })
  }
  for (const payment of payments) {
    if (payment.patient_id !== patient.id) continue
    unsorted.push({
      id: `payment-${payment.id}`,
      kind: 'payment',
      date: payment.paid_at,
      description: payment.invoice?.invoice_number
        ? `Payment for ${payment.invoice.invoice_number}`
        : 'Payment to account',
      amount: payment.amount,
      counted: !payment.voided,
      payment,
    })
  }

  // Same-day order: charges before the payment that settles them
  const dayOf = (e: Omit<AccountEntry, 'balance'>) => e.date.slice(0, 10)
  unsorted.sort((a, b) =>
    dayOf(a).localeCompare(dayOf(b)) ||
    Number(a.amount > 0) - Number(b.amount > 0) ||
    a.date.localeCompare(b.date)
  )

  let balance = 0
  let charged = 0
  let received = 0
  const entries = unsorted.map(entry => {
    if (entry.counted) {
      balance = round2(balance + entry.amount)
      if (entry.kind === 'payment') received += entry.amount
      else if (entry.amount < 0) charged -= entry.amount
      else received += entry.amount
    }
    return { ...entry, balance }
  })

  return { charged: round2(charged), received: round2(received), balance, entries }
}

/** Account balance for every patient, keyed by patient id (+ advance, − due). */
export function accountBalances(
  patients: Patient[],
  invoices: Invoice[],
  payments: Payment[],
  sessions: PatientSession[]
): Map<string, number> {
  const balances = new Map<string, number>()
  for (const p of patients) balances.set(p.id, p.opening_balance ?? 0)
  const add = (id: string, amount: number) => {
    if (balances.has(id)) balances.set(id, balances.get(id)! + amount)
  }
  for (const i of invoices) if (i.status !== 'draft') add(i.patient_id, -i.total_amount)
  for (const s of sessions) if (s.fee) add(s.patient_id, -s.fee)
  for (const p of effectivePayments(payments)) add(p.patient_id, p.amount)
  for (const [id, value] of balances) balances.set(id, round2(value))
  return balances
}

/** Total owed across all patients, and total advance held. */
export function accountTotals(balances: Map<string, number>): { due: number; advance: number; patientsDue: number } {
  let due = 0
  let advance = 0
  let patientsDue = 0
  for (const value of balances.values()) {
    if (value < 0) { due -= value; patientsDue++ }
    else advance += value
  }
  return { due: round2(due), advance: round2(advance), patientsDue }
}

/** Receipt number from the database, with a stable stand-in for demo-mode rows. */
export function receiptNumber(payment: Pick<Payment, 'id' | 'receipt_number'>): string {
  return payment.receipt_number ?? `RC-${payment.id.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase()}`
}
