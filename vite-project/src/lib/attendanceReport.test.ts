import { describe, it, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { buildAttendanceReport, formatDateList, registerMark } from './attendanceReport'
import { buildXlsx, columnName } from './xlsx'
import type { Attendance, Holiday } from './types'

const punch = (id: string, profile: string, date: string, inH: string, outH?: string, gps = true): Attendance => ({
  id,
  profile_id: profile,
  check_in_at: `${date}T${inH}:00`,
  check_out_at: outH ? `${date}T${outH}:00` : undefined,
  lat: gps ? 12.9 : null,
  lng: gps ? 77.6 : null,
  created_at: '',
})

const holiday = (d: string, name: string): Holiday => ({ id: d, holiday_date: d, name, is_national: false, created_at: '' })

// Dec 2026: the 6th is a Sunday
const people = [{ id: 'a', name: 'Asha', dailyHours: 8 }, { id: 'b', name: 'Bala' }]
const attendance = [
  punch('1', 'a', '2026-12-01', '09:00', '13:00'),
  punch('2', 'a', '2026-12-01', '14:00', '18:00'),
  punch('3', 'a', '2026-12-02', '09:00', '17:30', false),
  punch('4', 'a', '2026-12-08', '09:00'), // still on duty
  punch('5', 'b', '2026-11-30', '09:00', '17:00'), // outside the range
]
const report = buildAttendanceReport({
  attendance,
  people,
  from: '2026-12-01',
  to: '2026-12-08',
  holidays: [holiday('2026-12-03', 'Clinic closed')],
  today: new Date('2026-12-08T12:00:00'),
})
const asha = report.staff.find(s => s.person.id === 'a')!
const bala = report.staff.find(s => s.person.id === 'b')!
const day = (d: string) => report.days.find(x => x.date === d)!

describe('attendance report', () => {
  it('counts working days without Sundays or holidays', () => {
    expect(report.days).toHaveLength(8)
    expect(report.workingDays).toBe(6) // 1, 2, 4, 5, 7, 8
  })

  it('totals hours and days per person', () => {
    expect(asha.minutes).toBe(8 * 60 + 8.5 * 60)
    expect(asha.daysPresent).toBe(3)
    expect(asha.openPunches).toBe(1)
    expect(asha.regularized).toBe(1)
    // Two ways to count days: any punch, or hours ÷ 8 (16.5h → 2.1)
    expect(asha.daysByHours).toBe(2.1)
    expect(bala.daysByHours).toBe(0)
    // Today's open shift isn't averaged in as a zero day
    expect(asha.avgMinutesPerDay).toBe(495)
    // Absent on the 4th, 5th and 7th; today (8th) never counts as absent
    expect(asha.daysAbsent).toBe(3)
    expect(asha.absentDates).toEqual(['2026-12-04', '2026-12-05', '2026-12-07'])
    expect(formatDateList(asha.absentDates)).toBe('4 Dec, 5 Dec, 7 Dec')
  })

  it('lists people with no punches as absent on every past working day', () => {
    expect(bala.daysPresent).toBe(0)
    expect(bala.daysAbsent).toBe(5)
    expect(report.punches.some(p => p.profileId === 'b')).toBe(false)
  })

  it('marks the register', () => {
    const today = new Date('2026-12-08T12:00:00')
    expect(registerMark(asha, day('2026-12-01'), today)).toBe(8)
    expect(registerMark(asha, day('2026-12-02'), today)).toBe(8.5)
    expect(registerMark(asha, day('2026-12-03'), today)).toBe('H')
    expect(registerMark(asha, day('2026-12-04'), today)).toBe('A')
    expect(registerMark(asha, day('2026-12-06'), today)).toBe('WO')
    expect(registerMark(asha, day('2026-12-08'), today)).toBe('P')
    expect(registerMark(bala, day('2026-12-08'), today)).toBe('')
  })

  it('swaps a reversed range', () => {
    const r = buildAttendanceReport({ attendance, people, from: '2026-12-02', to: '2026-12-01', holidays: [] })
    expect([r.from, r.to]).toEqual(['2026-12-01', '2026-12-02'])
  })
})

describe('formatDateList', () => {
  it('adds the year only when dates cross a year', () => {
    expect(formatDateList([])).toBe('')
    expect(formatDateList(['2026-12-31', '2027-01-02'])).toBe('31 Dec 2026, 2 Jan 2027')
  })
})

describe('xlsx writer', () => {
  it('names columns like Excel', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA'])
  })

  it('writes a workbook with escaped text, numbers and dates', () => {
    const files = unzipSync(buildXlsx([
      { name: 'Sum/mary', columns: [{ header: 'Name' }, { header: 'Hours' }, { header: 'Day' }], rows: [['A & <B>', 7.5, new Date(2026, 11, 1)]] },
    ]))
    expect(Object.keys(files)).toContain('xl/worksheets/sheet1.xml')
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml'])
    expect(sheet).toContain('A &amp; &lt;B&gt;')
    expect(sheet).toContain('<c r="B2" s="3"><v>7.5</v></c>')
    expect(sheet).toContain('<c r="C2" s="2"><v>46357</v></c>') // 1 Dec 2026
    expect(strFromU8(files['xl/workbook.xml'])).toContain('name="Sum mary"')
  })
})
