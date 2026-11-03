import { describe, it, expect } from 'vitest'
import { accountBalances, accountTotals, patientAccount, receiptNumber } from './ledger'
import type { Invoice, Patient, PatientSession, Payment } from './types'

const patient = { id: 'p1', opening_balance: 0, created_at: '2026-10-01T00:00:00Z' } as Patient

const payment = (id: string, amount: number, paid_at: string, extra: Partial<Payment> = {}): Payment => ({
  id, invoice_id: null, patient_id: 'p1', amount, method: 'upi', paid_at, created_at: paid_at, ...extra,
})
const session = (id: string, fee: number, session_at: string, extra: Partial<PatientSession> = {}): PatientSession => ({
  id, patient_id: 'p1', session_at, fee, created_at: session_at, ...extra,
})
const invoice = (id: string, total: number, status: Invoice['status'] = 'sent'): Invoice => ({
  id, invoice_number: `INV-${id}`, patient_id: 'p1', status, issue_date: '2026-10-02', due_date: '2026-10-09',
  subtotal: total, tax_rate: 0, tax_amount: 0, discount_amount: 0, total_amount: total, items: [],
  created_at: '2026-10-02T00:00:00Z', updated_at: '2026-10-02T00:00:00Z',
})

describe('patientAccount', () => {
  it('keeps an advance and deducts walk-in session fees from it', () => {
    const account = patientAccount(
      patient,
      [],
      [payment('pay1', 3000, '2026-10-01')],
      [session('s1', 600, '2026-10-01T10:00:00Z'), session('s2', 600, '2026-10-03T10:00:00Z')]
    )
    expect(account.balance).toBe(1800)
    expect(account.charged).toBe(1200)
    expect(account.received).toBe(3000)
    // Same day: the session charge is listed before the payment
    expect(account.entries.map(e => e.kind)).toEqual(['session', 'payment', 'session'])
    expect(account.entries.map(e => e.balance)).toEqual([-600, 2400, 1800])
  })

  it('goes negative when charges exceed payments; ignores drafts, package sessions and voided payments', () => {
    const account = patientAccount(
      { ...patient, opening_balance: -400 },
      [invoice('1', 4500), invoice('2', 999, 'draft')],
      [payment('pay1', 2000, '2026-10-02', { invoice_id: '1' }), payment('pay2', 500, '2026-10-02', { voided: true })],
      [session('s1', 0, '2026-10-03T10:00:00Z', { package_id: 'pkg' })]
    )
    expect(account.balance).toBe(-400 - 4500 + 2000)
    expect(account.entries.find(e => e.id === 'payment-pay2')?.counted).toBe(false)
  })
})

describe('accountBalances / accountTotals', () => {
  it('sums dues and advances across patients', () => {
    const patients = [patient, { ...patient, id: 'p2' }]
    const balances = accountBalances(
      patients,
      [],
      [payment('pay1', 1000, '2026-10-01'), payment('pay2', 300, '2026-10-01', { patient_id: 'p2' })],
      [session('s1', 600, '2026-10-01T10:00:00Z', { patient_id: 'p2' })]
    )
    expect(balances.get('p1')).toBe(1000)
    expect(balances.get('p2')).toBe(-300)
    expect(accountTotals(balances)).toEqual({ due: 300, advance: 1000, patientsDue: 1 })
  })
})

describe('receiptNumber', () => {
  it('prefers the database number and falls back to an id-based one', () => {
    expect(receiptNumber({ id: 'abc', receipt_number: 'RC-00007' })).toBe('RC-00007')
    expect(receiptNumber({ id: 'a1b2c3d4-e5', receipt_number: null })).toBe('RC-A1B2C3')
  })
})
