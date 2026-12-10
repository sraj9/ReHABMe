import { differenceInMinutes, eachDayOfInterval, format, parseISO } from 'date-fns'
import { isWeeklyOff } from './scheduling'
import type { Attendance, Holiday } from './types'

/**
 * Attendance for a date range, shaped for the downloads: a per-staff
 * summary, a day-by-day register (the muster roll) and every punch.
 * Days are the local calendar day of the check-in, as on the attendance page.
 */

export interface ReportPerson {
  id: string
  name: string
  /** Hours that make a full day for this person; 8 when not set */
  dailyHours?: number
}

export interface ReportDay {
  /** yyyy-MM-dd */
  date: string
  kind: 'working' | 'weekly_off' | 'holiday'
  holiday?: string
  /** After today — nothing can be recorded yet */
  future: boolean
}

export interface ReportPunch {
  id: string
  profileId: string
  name: string
  date: string
  checkIn: string
  checkOut: string | null
  minutes: number
  regularized: boolean
  lat: number | null
  lng: number | null
}

export interface StaffAttendance {
  person: ReportPerson
  minutes: number
  /** Days with any punch — hours not considered */
  daysPresent: number
  /** Hours worked in full days of the person's daily hours — a 4h half day is 0.5 */
  daysByHours: number
  /** Average over days with completed hours, so today's open shift doesn't drag it down */
  avgMinutesPerDay: number
  /** Working days before today with no punch at all */
  daysAbsent: number
  /** Those days, yyyy-MM-dd, in order */
  absentDates: string[]
  openPunches: number
  regularized: number
  /** Per day: completed minutes, and whether a punch is still open */
  byDay: Map<string, { minutes: number; open: boolean }>
}

export interface AttendanceReport {
  from: string
  to: string
  days: ReportDay[]
  workingDays: number
  staff: StaffAttendance[]
  punches: ReportPunch[]
}

/** Minutes in one punch; an open (not yet checked-out) punch counts 0. */
export function punchMinutes(a: Attendance): number {
  return a.check_out_at ? Math.max(0, differenceInMinutes(parseISO(a.check_out_at), parseISO(a.check_in_at))) : 0
}

/** 465 → "7h 45m" */
export function formatMinutes(mins: number): string {
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

/** 465 → 7.75 */
export const toHours = (mins: number): number => Math.round((mins / 60) * 100) / 100

export const dayKey = (iso: string): string => format(parseISO(iso), 'yyyy-MM-dd')

/** ['2026-12-04', '2026-12-08'] → "4 Dec, 8 Dec"; the year is added when the dates span years */
export function formatDateList(dates: string[]): string {
  const spansYears = new Set(dates.map(d => d.slice(0, 4))).size > 1
  return dates.map(d => format(parseISO(`${d}T00:00:00`), spansYears ? 'd MMM yyyy' : 'd MMM')).join(', ')
}

export function buildAttendanceReport({
  attendance,
  people,
  from,
  to,
  holidays,
  today = new Date(),
}: {
  attendance: Attendance[]
  /** Staff to list even if they have no punches in the range */
  people: ReportPerson[]
  from: string
  to: string
  holidays: Holiday[]
  today?: Date
}): AttendanceReport {
  const [start, end] = from <= to ? [from, to] : [to, from]
  const todayKey = format(today, 'yyyy-MM-dd')
  const holidayNames = new Map(holidays.map(h => [h.holiday_date, h.name]))

  const days: ReportDay[] = eachDayOfInterval({
    start: parseISO(`${start}T00:00:00`),
    end: parseISO(`${end}T00:00:00`),
  }).map(d => {
    const date = format(d, 'yyyy-MM-dd')
    const holiday = holidayNames.get(date)
    return {
      date,
      kind: holiday ? 'holiday' : isWeeklyOff(d) ? 'weekly_off' : 'working',
      holiday,
      future: date > todayKey,
    }
  })

  const roster = new Map(people.map(p => [p.id, p]))
  const punches: ReportPunch[] = attendance
    .map(a => ({ a, date: dayKey(a.check_in_at) }))
    .filter(({ date }) => date >= start && date <= end)
    .map(({ a, date }) => {
      if (!roster.has(a.profile_id)) {
        roster.set(a.profile_id, {
          id: a.profile_id,
          name: a.profile?.full_name ?? 'Unknown',
          dailyHours: a.profile?.daily_working_hours ?? undefined,
        })
      }
      return {
        id: a.id,
        profileId: a.profile_id,
        name: (roster.get(a.profile_id) as ReportPerson).name,
        date,
        checkIn: a.check_in_at,
        checkOut: a.check_out_at ?? null,
        minutes: punchMinutes(a),
        regularized: !!a.is_regularized || a.lat == null || a.lng == null,
        lat: a.lat ?? null,
        lng: a.lng ?? null,
      }
    })
    .sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name) || x.checkIn.localeCompare(y.checkIn))

  const staff: StaffAttendance[] = [...roster.values()]
    .map(person => {
      const mine = punches.filter(p => p.profileId === person.id)
      const byDay = new Map<string, { minutes: number; open: boolean }>()
      for (const p of mine) {
        const day = byDay.get(p.date) ?? { minutes: 0, open: false }
        day.minutes += p.minutes
        day.open ||= !p.checkOut
        byDay.set(p.date, day)
      }
      const minutes = mine.reduce((sum, p) => sum + p.minutes, 0)
      const daysWithHours = [...byDay.values()].filter(d => d.minutes > 0).length
      const dailyHours = Number(person.dailyHours ?? 8)
      const absentDates = days
        .filter(d => d.kind === 'working' && d.date < todayKey && !byDay.has(d.date))
        .map(d => d.date)
      return {
        person,
        minutes,
        daysPresent: byDay.size,
        daysByHours: dailyHours > 0 ? Math.round((minutes / 60 / dailyHours) * 10) / 10 : 0,
        avgMinutesPerDay: daysWithHours > 0 ? Math.round(minutes / daysWithHours) : 0,
        daysAbsent: absentDates.length,
        absentDates,
        openPunches: mine.filter(p => !p.checkOut).length,
        regularized: mine.filter(p => p.regularized).length,
        byDay,
      }
    })
    .sort((x, y) => x.person.name.localeCompare(y.person.name))

  return {
    from: start,
    to: end,
    days,
    workingDays: days.filter(d => d.kind === 'working').length,
    staff,
    punches,
  }
}

/**
 * One cell of the register: hours worked that day, or a mark —
 * A absent, WO weekly off, H holiday, P punched in with no punch-out yet,
 * blank for today/future days not yet worked.
 */
export function registerMark(row: StaffAttendance, day: ReportDay, today: Date = new Date()): number | string {
  const entry = row.byDay.get(day.date)
  if (entry) return entry.minutes > 0 ? toHours(entry.minutes) : 'P'
  if (day.date >= format(today, 'yyyy-MM-dd')) return ''
  if (day.kind === 'weekly_off') return 'WO'
  if (day.kind === 'holiday') return 'H'
  return 'A'
}

export const REGISTER_LEGEND =
  'Numbers are hours worked. A = absent, WO = weekly off (Sunday), H = holiday, P = punched in but not out yet.'
