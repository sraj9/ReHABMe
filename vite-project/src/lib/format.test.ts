import { describe, it, expect } from 'vitest'
import { amountInWords, formatCurrency } from './format'

describe('formatCurrency', () => {
  it('formats with the rupee symbol and en-IN digit grouping', () => {
    expect(formatCurrency(123456)).toBe('₹1,23,456')
  })

  it('formats zero', () => {
    expect(formatCurrency(0)).toBe('₹0')
  })

  it('passes through Intl fraction options', () => {
    expect(formatCurrency(1500, { minimumFractionDigits: 2 })).toBe('₹1,500.00')
  })
})

describe('amountInWords', () => {
  it('uses Indian numbering', () => {
    expect(amountInWords(1500)).toBe('Rupees One Thousand Five Hundred Only')
    expect(amountInWords(125000)).toBe('Rupees One Lakh Twenty Five Thousand Only')
    expect(amountInWords(20000000)).toBe('Rupees Two Crore Only')
  })

  it('handles teens, zero and paise', () => {
    expect(amountInWords(612)).toBe('Rupees Six Hundred Twelve Only')
    expect(amountInWords(0)).toBe('Rupees Zero Only')
    expect(amountInWords(450.5)).toBe('Rupees Four Hundred Fifty and Fifty Paise Only')
  })
})
