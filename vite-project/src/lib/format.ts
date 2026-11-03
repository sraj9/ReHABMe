/** Single source of truth for money display — the clinic bills in INR. */
export function formatCurrency(amount: number, options?: Intl.NumberFormatOptions): string {
  return `₹${amount.toLocaleString('en-IN', options)}`
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100)
  const rest = n % 100
  const parts: string[] = []
  if (hundreds) parts.push(`${ONES[hundreds]} Hundred`)
  if (rest) parts.push(rest < 20 ? ONES[rest] : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? ` ${ONES[rest % 10]}` : ''}`)
  return parts.join(' ')
}

/** Rupee amount in words, Indian numbering — "Rupees One Thousand Five Hundred Only". */
export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount))
  const paise = Math.round((Math.abs(amount) - rupees) * 100)
  const scales: [number, string][] = [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand']]
  let rest = rupees
  const parts: string[] = []
  for (const [size, name] of scales) {
    const count = Math.floor(rest / size)
    if (count) parts.push(`${count >= 1000 ? amountInWords(count).replace(/^Rupees | Only$/g, '') : belowThousand(count)} ${name}`)
    rest %= size
  }
  if (rest) parts.push(belowThousand(rest))
  const words = parts.join(' ') || 'Zero'
  return `Rupees ${words}${paise ? ` and ${belowThousand(paise)} Paise` : ''} Only`
}
