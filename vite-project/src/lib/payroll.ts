import { differenceInMinutes, eachDayOfInterval, endOfMonth, format, parseISO, startOfMonth } from 'date-fns'
import { isWeeklyOff } from './scheduling'
import type { Attendance, Holiday, StaffProfile } from './types'

/** Pay by days present (any punch that day counts) or by hours worked */
export type PayBasis = 'days' | 'hours'

export interface PayoutBreakdown {
  /** Days the clinic is open this month (excludes Sundays and holidays) */
  workingDays: number
  /** workingDays × the staff member's daily hours */
  expectedHours: number
  /** Hours actually recorded in attendance */
  actualHours: number
  /** Days with at least one punch, even one not yet punched out */
  daysPresent: number
  /** Working days before today with no punch at all, yyyy-MM-dd */
  absentDates: string[]
  /** Worked against expected on the chosen basis, 0 when nothing is expected */
  ratio: number
  /** Salary scaled by the ratio — null when no salary is set */
  payout: number | null
  holidays: Holiday[]
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Local calendar day of a punch, as shown on the attendance page */
const localDay = (iso: string) => format(parseISO(iso), 'yyyy-MM-dd')

/** Days the clinic is open in a month: not Sunday, not a holiday. */
export function workingDaysInMonth(month: Date, holidays: Holiday[]): Date[] {
  const holidayDates = new Set(holidays.map(h => h.holiday_date))
  return eachDayOfInterval({ start: startOfMonth(month), end: endOfMonth(month) }).filter(
    d => !isWeeklyOff(d) && !holidayDates.has(format(d, 'yyyy-MM-dd'))
  )
}

/**
 * One staff member's month: hours from completed punches, and days with
 * any punch at all (so a day still on duty already counts as present).
 */
export function hoursWorked(
  profileId: string,
  month: Date,
  attendance: Attendance[]
): { hours: number; days: number; dates: Set<string> } {
  const prefix = format(month, 'yyyy-MM')
  const mine = attendance.filter(a => a.profile_id === profileId && localDay(a.check_in_at).startsWith(prefix))
  const minutes = mine.reduce(
    (sum, a) => sum + (a.check_out_at ? Math.max(0, differenceInMinutes(parseISO(a.check_out_at), parseISO(a.check_in_at))) : 0),
    0
  )
  const dates = new Set(mine.map(a => localDay(a.check_in_at)))
  return { hours: round1(minutes / 60), days: dates.size, dates }
}

/**
 * Pro-rata payout: the salary scaled by days present against working days,
 * or by hours worked against hours expected. Uncapped, so overtime shows
 * above 100% and the admin can see it rather than having it silently trimmed.
 */
export function payoutFor(
  staff: StaffProfile,
  month: Date,
  attendance: Attendance[],
  holidays: Holiday[],
  basis: PayBasis = 'hours',
  today: Date = new Date()
): PayoutBreakdown {
  const monthHolidays = holidays.filter(h => h.holiday_date.startsWith(format(month, 'yyyy-MM')))
  const openDays = workingDaysInMonth(month, holidays).map(d => format(d, 'yyyy-MM-dd'))
  const workingDays = openDays.length
  const dailyHours = Number(staff.daily_working_hours ?? 8)
  const expectedHours = round1(workingDays * dailyHours)
  const { hours: actualHours, days: daysPresent, dates } = hoursWorked(staff.id, month, attendance)
  const todayKey = format(today, 'yyyy-MM-dd')
  const ratio = basis === 'days'
    ? (workingDays > 0 ? daysPresent / workingDays : 0)
    : (expectedHours > 0 ? actualHours / expectedHours : 0)
  const salary = staff.monthly_salary != null ? Number(staff.monthly_salary) : null

  return {
    workingDays,
    expectedHours,
    actualHours,
    daysPresent,
    absentDates: openDays.filter(d => d < todayKey && !dates.has(d)),
    ratio,
    payout: salary != null ? Math.round(salary * ratio) : null,
    holidays: monthHolidays,
  }
}
