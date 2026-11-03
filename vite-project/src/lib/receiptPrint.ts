import { format, parseISO } from 'date-fns'
import { amountInWords, formatCurrency } from './format'
import { receiptNumber } from './ledger'
import type { Patient, Payment, PaymentMethod } from './types'

const methodLabels: Record<PaymentMethod, string> = {
  cash: 'Cash', upi: 'UPI', card: 'Card', bank_transfer: 'Bank Transfer', other: 'Other',
}

function esc(value: string | undefined | null): string {
  return (value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

const money = (n: number) => formatCurrency(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * Opens a printable payment receipt in a new window and triggers the print
 * dialog (print or "Save as PDF"). `balanceAfter` is the patient's account
 * balance right after this payment (+ advance, − due). Returns false if the
 * pop-up was blocked.
 */
export function printReceipt(payment: Payment, patient: Patient | undefined, balanceAfter?: number): boolean {
  const win = window.open('', '_blank', 'width=800,height=760')
  if (!win) return false

  const number = receiptNumber(payment)
  const towards = payment.invoice?.invoice_number ? `Invoice ${payment.invoice.invoice_number}` : 'Patient account (sessions / advance)'
  const balanceRow = balanceAfter === undefined
    ? ''
    : `<div class="row"><span>Account balance after this payment</span><strong class="${balanceAfter < 0 ? 'due' : 'adv'}">${
        balanceAfter < 0 ? `${money(-balanceAfter)} due` : balanceAfter > 0 ? `${money(balanceAfter)} advance` : 'Settled'
      }</strong></div>`

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${esc(number)} — ReHABMe</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Inter, system-ui, sans-serif; color: #1a2332; padding: 40px; font-size: 13px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #3d9cd6; padding-bottom: 16px; }
  .brand { display: flex; align-items: center; gap: 10px; }
  .brand img { height: 44px; }
  .brand h1 { font-size: 20px; color: #3d9cd6; }
  .brand p { font-size: 11px; color: #6b7280; }
  .meta { text-align: right; }
  .meta h2 { font-size: 22px; letter-spacing: 1px; }
  .meta .num { font-size: 13px; color: #3d9cd6; font-weight: 600; margin-top: 2px; }
  .meta .date { font-size: 12px; color: #6b7280; margin-top: 2px; }
  .from { margin: 24px 0 18px; }
  .from h3 { font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: #9ca3af; margin-bottom: 6px; }
  .from p { line-height: 1.5; }
  .amount { background: #f4f7ed; border-radius: 12px; padding: 18px 20px; display: flex; justify-content: space-between; align-items: center; }
  .amount .fig { font-size: 26px; font-weight: 700; }
  .amount .words { font-size: 12px; color: #4b5563; margin-top: 4px; }
  .paid { background: #dcfce7; color: #15803d; padding: 4px 12px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 1px; }
  .rows { margin-top: 18px; }
  .row { display: flex; justify-content: space-between; padding: 9px 2px; border-bottom: 1px solid #f3f4f6; }
  .row span { color: #6b7280; }
  .due { color: #b91c1c; }
  .adv { color: #15803d; }
  .sign { margin-top: 48px; display: flex; justify-content: flex-end; }
  .sign div { border-top: 1px solid #9ca3af; padding-top: 6px; width: 200px; text-align: center; font-size: 11px; color: #6b7280; }
  .foot { margin-top: 36px; padding-top: 12px; border-top: 1px solid #e5e7eb; text-align: center; font-size: 11px; color: #9ca3af; }
  @media print { body { padding: 16px; } }
</style>
</head>
<body>
  <div class="head">
    <div class="brand">
      <img src="${window.location.origin}/logo.svg" alt="" onerror="this.style.display='none'">
      <div>
        <h1>ReHABMe</h1>
        <p>Rehabilitation &amp; Physiotherapy Center</p>
      </div>
    </div>
    <div class="meta">
      <h2>RECEIPT</h2>
      <p class="num">${esc(number)}</p>
      <p class="date">${format(parseISO(payment.paid_at), 'MMMM d, yyyy')}</p>
    </div>
  </div>

  <div class="from">
    <h3>Received From</h3>
    <p><strong>${esc(patient?.full_name ?? payment.patient?.full_name ?? 'Patient')}</strong></p>
    ${patient?.mrn ? `<p>${esc(patient.mrn)}</p>` : ''}
    ${patient?.phone ? `<p>${esc(patient.phone)}</p>` : ''}
  </div>

  <div class="amount">
    <div>
      <p class="fig">${money(payment.amount)}</p>
      <p class="words">${esc(amountInWords(payment.amount))}</p>
    </div>
    <span class="paid">${payment.voided ? 'VOID' : 'PAID'}</span>
  </div>

  <div class="rows">
    <div class="row"><span>Payment method</span><strong>${esc(methodLabels[payment.method])}</strong></div>
    <div class="row"><span>Towards</span><strong>${esc(towards)}</strong></div>
    ${payment.notes ? `<div class="row"><span>Notes</span><strong>${esc(payment.notes)}</strong></div>` : ''}
    ${payment.receiver?.full_name ? `<div class="row"><span>Received by</span><strong>${esc(payment.receiver.full_name)}</strong></div>` : ''}
    ${balanceRow}
  </div>

  <div class="sign"><div>Authorised signatory</div></div>

  <div class="foot">Thank you for choosing ReHABMe Rehabilitation &amp; Physiotherapy Center</div>

  <script>window.onload = function () { window.print() }</script>
</body>
</html>`

  win.document.write(html)
  win.document.close()
  win.focus()
  return true
}
