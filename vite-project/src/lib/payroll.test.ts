import { describe, it, expect } from 'vitest'
import { format } from 'date-fns'
import { payoutFor, workingDaysInMonth } from './payroll'
import type { Attendance, Holiday, StaffProfile } from './types'

const staff = (over: Partial<StaffProfile> = {}): StaffProfile => ({
  id: 's1', user_id: 'u1', full_name: 'Dr. Test', role: 'therapist',
  is_active: true, monthly_salary: 30000, daily_working_hours: 8,
  created_at: '', updated_at: '', ...over,
})

const att = (date: string, inH: string, outH: string): Attendance => ({
  id: `${date}-${inH}`, profile_id: 's1',
  check_in_at: `${date}T${inH}:00`, check_out_at: `${date}T${outH}:00`,
  created_at: '',
})

const holiday = (d: string, name: string): Holiday =>
  ({ id: d, holiday_date: d, name, is_national: false, created_at: '' })

describe('payroll', () => {
  it('excludes Sundays from working days', () => {
    // September 2026: 30 days, 4 Sundays (6, 13, 20, 27)
    const days = workingDaysInMonth(new Date('2026-09-01T00:00:00'), [])
    expect(days.length).toBe(26)
  })

  it('excludes holidays too', () => {
    const days = workingDaysInMonth(new Date('2026-09-01T00:00:00'), [holiday('2026-09-02', 'Test Day')])
    expect(days.length).toBe(25)
  })

  it('pays the full salary when hours match expectation', () => {
    const month = new Date('2026-09-01T00:00:00')
    const days = workingDaysInMonth(month, [])
    // Work a full 8h on every working day
    // format() keeps the local calendar date; toISOString() would shift it in IST
    const attendance = days.map(d => att(format(d, 'yyyy-MM-dd'), '09:00', '17:00'))
    const calc = payoutFor(staff(), month, attendance, [])
    expect(calc.expectedHours).toBe(208) // 26 days x 8h
    expect(calc.actualHours).toBe(208)
    expect(calc.payout).toBe(30000)
  })

  it('pro-rates the payout when hours fall short', () => {
    const month = new Date('2026-09-01T00:00:00')
    // Only 13 of 26 days worked => half the salary
    const attendance = ['01','02','03','04','07','08','09','10','11','14','15','16','17']
      .map(d => att(`2026-09-${d}`, '09:00', '17:00'))
    const calc = payoutFor(staff(), month, attendance, [])
    expect(calc.daysPresent).toBe(13)
    expect(calc.payout).toBe(15000)
  })

  it('pays by days present, whatever the hours, on the days basis', () => {
    const month = new Date('2026-09-01T00:00:00')
    // 13 of 26 working days, one of them only 2 hours and one never punched out
    const attendance = ['01','02','03','04','07','08','09','10','11','14','15','16']
      .map(d => att(`2026-09-${d}`, '09:00', d === '16' ? '11:00' : '17:00'))
    attendance.push({ id: 'open', profile_id: 's1', check_in_at: '2026-09-17T09:00:00', created_at: '' })
    const calc = payoutFor(staff(), month, attendance, [], 'days')
    expect(calc.daysPresent).toBe(13)
    expect(calc.ratio).toBe(0.5)
    expect(calc.payout).toBe(15000)
    // The hours basis still pays for hours actually completed
    expect(payoutFor(staff(), month, attendance, [], 'hours').payout).toBeLessThan(15000)
  })

  it('lists absent working days up to yesterday', () => {
    const month = new Date('2026-09-01T00:00:00')
    // Present 1st and 3rd; the 6th is a Sunday; the 7th is a holiday; today is the 9th
    const attendance = [att('2026-09-01', '09:00', '17:00'), att('2026-09-03', '09:00', '17:00')]
    const calc = payoutFor(staff(), month, attendance, [holiday('2026-09-07', 'Closed')], 'days', new Date('2026-09-09T12:00:00'))
    expect(calc.absentDates).toEqual(['2026-09-02', '2026-09-04', '2026-09-05', '2026-09-08'])
  })

  it('reports no payout when a salary has not been set', () => {
    const calc = payoutFor(staff({ monthly_salary: null }), new Date('2026-09-01T00:00:00'), [], [])
    expect(calc.payout).toBeNull()
  })

  it('ignores entries with no check-out', () => {
    const open: Attendance = { id: 'o', profile_id: 's1', check_in_at: '2026-09-01T09:00:00', created_at: '' }
    const calc = payoutFor(staff(), new Date('2026-09-01T00:00:00'), [open], [])
    expect(calc.actualHours).toBe(0)
    // ...but the day still counts as present
    expect(calc.daysPresent).toBe(1)
  })
})
