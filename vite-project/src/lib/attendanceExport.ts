import { format, parseISO } from 'date-fns'
import { jsPDF } from 'jspdf'
import { autoTable, type CellInput } from 'jspdf-autotable'
import { buildXlsx, downloadFile, type XlsxCell } from './xlsx'
import { formatMinutes, registerMark, REGISTER_LEGEND, toHours, type AttendanceReport } from './attendanceReport'

/**
 * Attendance downloads. Loaded on demand from the attendance page, so the
 * PDF and zip libraries stay out of the main bundle.
 */

const BRAND: [number, number, number] = [61, 156, 214]
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const asDate = (key: string) => parseISO(`${key}T00:00:00`)
const time = (iso: string) => format(parseISO(iso), 'h:mm a')

const DAY_COUNTS_NOTE =
  'Days present = days with any punch, hours not counted. Days by hours = hours worked / hours per day, so a 4h half day is 0.5.'

/** Longer than a month the register gets too wide to print; the sheet always has it. */
const PDF_REGISTER_MAX_DAYS = 31

export interface ExportOptions {
  /** Shown in the header, e.g. "All staff" or a name */
  scope: string
}

export function periodLabel(report: AttendanceReport): string {
  return report.from === report.to
    ? format(asDate(report.from), 'd MMM yyyy')
    : `${format(asDate(report.from), 'd MMM yyyy')} to ${format(asDate(report.to), 'd MMM yyyy')}`
}

function fileName(report: AttendanceReport, opts: ExportOptions, ext: string): string {
  const scope = opts.scope === 'All staff' ? '' : `_${opts.scope.replace(/[^\w-]+/g, '-')}`
  const range = report.from === report.to ? report.from : `${report.from}_to_${report.to}`
  return `attendance_${range}${scope}.${ext}`
}

const holidaysIn = (report: AttendanceReport) =>
  report.days.filter(d => d.holiday).map(d => `${format(asDate(d.date), 'd MMM')} ${d.holiday}`)

// ------------------------------------------------------------------
// Excel / Google Sheets
// ------------------------------------------------------------------

export function downloadAttendanceSheet(report: AttendanceReport, opts: ExportOptions): void {
  const summaryRows: XlsxCell[][] = report.staff.map(s => [
    s.person.name,
    s.daysPresent,
    s.daysByHours,
    s.daysAbsent,
    toHours(s.minutes),
    toHours(s.avgMinutesPerDay),
    s.regularized,
    s.openPunches,
  ])
  const holidays = holidaysIn(report)
  summaryRows.push(
    [],
    ['Period', periodLabel(report)],
    ['Staff', opts.scope],
    ['Working days', report.workingDays],
    ['Holidays', holidays.length ? holidays.join(', ') : 'None'],
    ['Generated', format(new Date(), 'd MMM yyyy, h:mm a')],
    [],
    [DAY_COUNTS_NOTE],
  )

  const registerRows: XlsxCell[][] = report.staff.map(s => [
    s.person.name,
    ...report.days.map(d => registerMark(s, d)),
    s.daysPresent,
    s.daysByHours,
    s.daysAbsent,
    toHours(s.minutes),
  ])
  registerRows.push([], [REGISTER_LEGEND], [DAY_COUNTS_NOTE])

  const punchRows: XlsxCell[][] = report.punches.map(p => [
    asDate(p.date),
    format(asDate(p.date), 'EEE'),
    p.name,
    time(p.checkIn),
    p.checkOut ? time(p.checkOut) : 'On duty',
    p.checkOut ? toHours(p.minutes) : null,
    p.regularized ? 'Regularized' : 'GPS',
    p.lat != null && p.lng != null ? `https://maps.google.com/?q=${p.lat},${p.lng}` : '',
  ])

  const data = buildXlsx([
    {
      name: 'Summary',
      columns: [
        { header: 'Staff', width: 26 },
        { header: 'Days present', width: 13 },
        { header: 'Days by hours', width: 14 },
        { header: 'Days absent', width: 13 },
        { header: 'Total hours', width: 13 },
        { header: 'Avg hours / day', width: 15 },
        { header: 'Regularized punches', width: 19 },
        { header: 'Open punches', width: 13 },
      ],
      rows: summaryRows,
    },
    {
      name: 'Register',
      columns: [
        { header: 'Staff', width: 24 },
        ...report.days.map(d => ({ header: format(asDate(d.date), 'd EEE'), width: 7 })),
        { header: 'Present', width: 9 },
        { header: 'By hours', width: 10 },
        { header: 'Absent', width: 9 },
        { header: 'Hours', width: 9 },
      ],
      rows: registerRows,
    },
    {
      name: 'Punches',
      columns: [
        { header: 'Date', width: 13 },
        { header: 'Day', width: 6 },
        { header: 'Staff', width: 24 },
        { header: 'Check in', width: 11 },
        { header: 'Check out', width: 11 },
        { header: 'Hours', width: 8 },
        { header: 'Source', width: 12 },
        { header: 'Check-in location', width: 42 },
      ],
      rows: punchRows,
    },
  ])
  downloadFile(data, fileName(report, opts, 'xlsx'), XLSX_TYPE)
}

// ------------------------------------------------------------------
// PDF (A4 landscape)
// ------------------------------------------------------------------

export function downloadAttendancePdf(report: AttendanceReport, opts: ExportOptions): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 10
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY

  // Header
  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(...BRAND)
  doc.text('ReHABMe', margin, 15)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(107, 114, 128)
  doc.text('Rehabilitation & Physiotherapy Center', margin, 20)
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(26, 35, 50)
  doc.text('Staff Attendance', pageWidth - margin, 15, { align: 'right' })
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(107, 114, 128)
  doc.text(`${periodLabel(report)}  |  ${opts.scope}`, pageWidth - margin, 20, { align: 'right' })
  doc.setDrawColor(...BRAND).setLineWidth(0.8).line(margin, 23, pageWidth - margin, 23)

  const holidays = holidaysIn(report)
  doc.setFontSize(9).setTextColor(75, 85, 99)
  doc.text(
    `${report.workingDays} working day${report.workingDays === 1 ? '' : 's'}  |  Sundays off  |  Holidays: ${holidays.length ? holidays.join(', ') : 'none'}`,
    margin,
    29,
    { maxWidth: pageWidth - margin * 2 }
  )

  const base = {
    margin: { left: margin, right: margin, bottom: 14 },
    styles: { fontSize: 8, cellPadding: 1.6, textColor: [26, 35, 50] as [number, number, number] },
    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold' as const },
  }

  // Summary
  autoTable(doc, {
    ...base,
    startY: 33,
    theme: 'striped',
    head: [['Staff', 'Days present', 'Days by hours', 'Days absent', 'Total hours', 'Avg / day', 'Regularized', 'Open punches']],
    body: report.staff.map(s => [
      s.person.name,
      s.daysPresent,
      s.daysByHours.toFixed(1),
      s.daysAbsent,
      formatMinutes(s.minutes),
      formatMinutes(s.avgMinutesPerDay),
      s.regularized,
      s.openPunches,
    ]),
  })

  // Register — one column per day
  if (report.days.length <= PDF_REGISTER_MAX_DAYS && report.staff.length > 0) {
    const dayWidth = Math.min(8, (pageWidth - margin * 2 - 38 - 44) / report.days.length)
    autoTable(doc, {
      ...base,
      startY: lastY() + 8,
      theme: 'grid',
      tableWidth: 'wrap',
      styles: { ...base.styles, fontSize: 6.5, cellPadding: 0.6, halign: 'center', lineColor: [229, 231, 235], lineWidth: 0.1 },
      headStyles: { ...base.headStyles, fontSize: 6.5 },
      columnStyles: {
        0: { halign: 'left', cellWidth: 38 },
        ...Object.fromEntries(report.days.map((_, i) => [i + 1, { cellWidth: dayWidth }])),
        [report.days.length + 1]: { cellWidth: 10 },
        [report.days.length + 2]: { cellWidth: 12 },
        [report.days.length + 3]: { cellWidth: 10 },
        [report.days.length + 4]: { cellWidth: 12 },
      },
      head: [[
        'Staff',
        ...report.days.map(d => `${format(asDate(d.date), 'd')}\n${format(asDate(d.date), 'EEEEEE')}`),
        'Pres.',
        'By hrs',
        'Abs.',
        'Hours',
      ]],
      body: report.staff.map(s => [
        s.person.name,
        ...report.days.map(d => {
          const mark = registerMark(s, d)
          return typeof mark === 'number' ? mark.toFixed(1) : mark
        }),
        s.daysPresent,
        s.daysByHours.toFixed(1),
        s.daysAbsent,
        toHours(s.minutes).toFixed(1),
      ] as CellInput[]),
      didParseCell: cell => {
        if (cell.section !== 'body' || cell.column.index === 0) return
        const text = String(cell.cell.raw ?? '')
        if (text === 'A') cell.cell.styles.textColor = [185, 28, 28]
        else if (text === 'WO' || text === 'H') cell.cell.styles.textColor = [156, 163, 175]
        else if (text === 'P') cell.cell.styles.textColor = [21, 128, 61]
      },
    })
    doc.setFontSize(7).setTextColor(107, 114, 128)
    doc.text(`${REGISTER_LEGEND}  ${DAY_COUNTS_NOTE}`, margin, lastY() + 4, { maxWidth: pageWidth - margin * 2 })
  }

  // Daily log — every punch, grouped per person per day
  const groups = new Map<string, typeof report.punches>()
  for (const p of report.punches) {
    const key = `${p.date}|${p.name}|${p.profileId}`
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  autoTable(doc, {
    ...base,
    startY: lastY() + 10,
    theme: 'striped',
    head: [['Date', 'Staff', 'Punches', 'Hours']],
    columnStyles: { 0: { cellWidth: 32 }, 1: { cellWidth: 45 }, 3: { cellWidth: 22, halign: 'right' } },
    body: groups.size === 0
      ? [[{ content: 'No punches in this period', colSpan: 4, styles: { halign: 'center', textColor: [107, 114, 128] } }]]
      : [...groups.values()].map(list => [
          format(asDate(list[0].date), 'EEE, d MMM yyyy'),
          list[0].name,
          list
            .map(p => `${time(p.checkIn)} - ${p.checkOut ? time(p.checkOut) : 'on duty'}${p.regularized ? ' (reg)' : ''}`)
            .join(',   '),
          list.every(p => !p.checkOut) ? 'on duty' : formatMinutes(list.reduce((sum, p) => sum + p.minutes, 0)),
        ]),
  })

  // Footer on every page
  const pages = doc.getNumberOfPages()
  const generated = `Generated ${format(new Date(), 'd MMM yyyy, h:mm a')}`
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFontSize(7).setTextColor(156, 163, 175)
    doc.text(generated, margin, pageHeight - 6)
    doc.text(`Page ${i} of ${pages}`, pageWidth - margin, pageHeight - 6, { align: 'right' })
  }

  downloadFile(doc.output('blob'), fileName(report, opts, 'pdf'), 'application/pdf')
}
