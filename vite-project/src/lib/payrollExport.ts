import { format, parseISO } from 'date-fns'
import { autoTable } from 'jspdf-autotable'
import { buildXlsx, downloadFile, XLSX_TYPE, type XlsxCell } from './xlsx'
import { finishReport, MARGIN, pdfMoney, startReport, tableBase } from './pdfReport'
import { formatDateList } from './attendanceReport'
import type { PayBasis, PayoutBreakdown } from './payroll'
import type { Holiday, StaffProfile } from './types'

/**
 * Monthly payout downloads, matching the Payroll tab for the chosen month
 * and pay basis. Loaded on demand like the attendance downloads.
 */

export interface PayrollExport {
  month: Date
  basis: PayBasis
  rows: { member: StaffProfile; calc: PayoutBreakdown }[]
  /** Holidays in this month */
  holidays: Holiday[]
}

const basisLabel = (basis: PayBasis) => (basis === 'days' ? 'Days present' : 'Hours worked')

const formula = (basis: PayBasis) =>
  basis === 'days'
    ? 'Payout = salary x (days present / working days). Any punch on a day marks it present; hours are not counted.'
    : 'Payout = salary x (hours worked / hours expected). Expected = working days x hours per day.'

const OVERTIME_NOTE = 'Over 100% means overtime — adjust manually when paying. Absent = working days before today with no punch.'

const holidayList = (holidays: Holiday[]) =>
  holidays.length
    ? holidays.map(h => `${format(parseISO(`${h.holiday_date}T00:00:00`), 'd MMM')} ${h.name}`).join(', ')
    : 'None'

const fileName = (data: PayrollExport, ext: string) => `payroll_${format(data.month, 'yyyy-MM')}_by-${data.basis}.${ext}`

const salaryOf = (m: StaffProfile) => (m.monthly_salary != null ? Number(m.monthly_salary) : null)
const totalPayout = (data: PayrollExport) => data.rows.reduce((sum, r) => sum + (r.calc.payout ?? 0), 0)

// ------------------------------------------------------------------
// Excel / Google Sheets
// ------------------------------------------------------------------

export function downloadPayrollSheet(data: PayrollExport): void {
  const workingDays = data.rows[0]?.calc.workingDays ?? 0
  const rows: XlsxCell[][] = data.rows.map(({ member, calc }) => [
    member.full_name,
    salaryOf(member) ?? 'not set',
    calc.workingDays,
    calc.daysPresent,
    calc.absentDates.length,
    formatDateList(calc.absentDates),
    Number(member.daily_working_hours ?? 8),
    calc.expectedHours,
    calc.actualHours,
    Math.round(calc.ratio * 100),
    calc.payout,
  ])
  rows.push(
    ['Total', null, null, null, null, null, null, null, null, null, totalPayout(data)],
    [],
    ['Month', format(data.month, 'MMMM yyyy')],
    ['Pay by', basisLabel(data.basis)],
    ['Working days', workingDays],
    ['Holidays', holidayList(data.holidays)],
    ['Generated', format(new Date(), 'd MMM yyyy, h:mm a')],
    [],
    [formula(data.basis)],
    [OVERTIME_NOTE],
  )

  downloadFile(
    buildXlsx([{
      name: `Payroll ${format(data.month, 'MMM yyyy')}`,
      columns: [
        { header: 'Staff', width: 26 },
        { header: 'Salary (₹)', width: 12 },
        { header: 'Working days', width: 13 },
        { header: 'Days present', width: 13 },
        { header: 'Days absent', width: 12 },
        { header: 'Absent dates', width: 40 },
        { header: 'Hours / day', width: 11 },
        { header: 'Expected hours', width: 15 },
        { header: 'Worked hours', width: 13 },
        { header: 'Attendance %', width: 13 },
        { header: `Payout (₹) by ${data.basis}`, width: 17 },
      ],
      rows,
    }]),
    fileName(data, 'xlsx'),
    XLSX_TYPE
  )
}

// ------------------------------------------------------------------
// PDF (A4 landscape)
// ------------------------------------------------------------------

export function downloadPayrollPdf(data: PayrollExport): void {
  const workingDays = data.rows[0]?.calc.workingDays ?? 0
  const { doc, pageWidth, startY, lastY } = startReport(
    'Monthly Payout',
    `${format(data.month, 'MMMM yyyy')}  |  Pay by ${basisLabel(data.basis).toLowerCase()}`,
    `${workingDays} working days  |  Sundays off  |  Holidays: ${holidayList(data.holidays)}`
  )

  autoTable(doc, {
    ...tableBase,
    startY,
    theme: 'striped',
    head: [['Staff', 'Salary', 'Working days', 'Present', 'Absent', 'Absent dates', 'Hrs / day', 'Expected', 'Worked', 'Attendance', 'Payout']],
    columnStyles: {
      0: { cellWidth: 40 },
      1: { halign: 'right' },
      5: { cellWidth: 62 },
      10: { halign: 'right', fontStyle: 'bold' },
    },
    body: data.rows.map(({ member, calc }) => {
      const salary = salaryOf(member)
      return [
        member.full_name,
        salary != null ? pdfMoney(salary) : 'not set',
        calc.workingDays,
        calc.daysPresent,
        calc.absentDates.length,
        formatDateList(calc.absentDates) || '-',
        `${Number(member.daily_working_hours ?? 8)}h`,
        `${calc.expectedHours}h`,
        `${calc.actualHours}h`,
        `${Math.round(calc.ratio * 100)}%`,
        calc.payout != null ? pdfMoney(calc.payout) : '-',
      ]
    }),
    foot: [[
      { content: `Total payout for ${format(data.month, 'MMMM yyyy')}`, colSpan: 10 },
      { content: pdfMoney(totalPayout(data)), styles: { halign: 'right' } },
    ]],
    footStyles: { fillColor: [244, 247, 237], textColor: [26, 35, 50], fontStyle: 'bold' },
  })

  doc.setFontSize(8).setTextColor(107, 114, 128)
  doc.text(`${formula(data.basis)}  ${OVERTIME_NOTE.replace('—', '-')}`, MARGIN, lastY() + 6, { maxWidth: pageWidth - MARGIN * 2 })

  downloadFile(finishReport(doc), fileName(data, 'pdf'), 'application/pdf')
}
