import { format } from 'date-fns'
import { jsPDF } from 'jspdf'
import type { UserOptions } from 'jspdf-autotable'

/**
 * Shared look for the downloadable PDF reports (attendance, payroll):
 * A4 landscape, ReHABMe header, info line, and page footers.
 */

export const BRAND: [number, number, number] = [61, 156, 214]
export const MARGIN = 10

/** The built-in PDF fonts have no ₹ glyph, so amounts read "Rs. 1,23,456". */
export const pdfMoney = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`

/** Table styling shared by every report table */
export const tableBase = {
  margin: { left: MARGIN, right: MARGIN, bottom: 14 },
  styles: { fontSize: 8, cellPadding: 1.6, textColor: [26, 35, 50] as [number, number, number] },
  headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold' as const },
} satisfies Partial<UserOptions>

export function startReport(title: string, subtitle: string, info: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()

  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(...BRAND)
  doc.text('ReHABMe', MARGIN, 15)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(107, 114, 128)
  doc.text('Rehabilitation & Physiotherapy Center', MARGIN, 20)
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(26, 35, 50)
  doc.text(title, pageWidth - MARGIN, 15, { align: 'right' })
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(107, 114, 128)
  doc.text(subtitle, pageWidth - MARGIN, 20, { align: 'right' })
  doc.setDrawColor(...BRAND).setLineWidth(0.8).line(MARGIN, 23, pageWidth - MARGIN, 23)

  doc.setFontSize(9).setTextColor(75, 85, 99)
  doc.text(info, MARGIN, 29, { maxWidth: pageWidth - MARGIN * 2 })

  return {
    doc,
    pageWidth,
    /** Where the first table starts */
    startY: 33,
    /** Bottom of the table drawn last */
    lastY: () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY,
  }
}

/** "Generated …" and "Page x of y" on every page, then the PDF as a file. */
export function finishReport(doc: jsPDF): Blob {
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const pages = doc.getNumberOfPages()
  const generated = `Generated ${format(new Date(), 'd MMM yyyy, h:mm a')}`
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFontSize(7).setTextColor(156, 163, 175)
    doc.text(generated, MARGIN, pageHeight - 6)
    doc.text(`Page ${i} of ${pages}`, pageWidth - MARGIN, pageHeight - 6, { align: 'right' })
  }
  return doc.output('blob')
}
