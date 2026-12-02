import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

const safeSpreadsheetValue = (value) => {
  if (typeof value !== 'string') return value ?? '';
  const firstCharacter = value.trimStart().charAt(0);
  return ['=', '+', '@', '-'].includes(firstCharacter) ? `'${value}` : value;
};

export const fetchAllPages = async (getList, params = {}, pageSize = 100) => {
  const allRows = [];
  let page = 1;
  let expectedCount = null;

  while (true) {
    const response = await getList({ ...params, page, page_size: pageSize });
    const payload = response?.data;
    const rows = Array.isArray(payload) ? payload : payload?.results;

    if (!Array.isArray(rows)) {
      throw new Error('The server returned an unexpected export response.');
    }

    if (expectedCount === null && Number.isFinite(Number(payload?.count))) {
      expectedCount = Number(payload.count);
    }

    allRows.push(...rows);
    if (rows.length === 0 || Array.isArray(payload) || !payload.next ||
        (expectedCount !== null && allRows.length >= expectedCount)) {
      break;
    }

    page += 1;
    if (page > 10000) {
      throw new Error('Export stopped because the result set exceeded the safety limit.');
    }
  }

  return allRows;
};

export const exportToExcel = ({ filename, sheetName, title, columns, rows }) => {
  if (!rows.length) throw new Error('There are no records to export.');
  const worksheet = XLSX.utils.aoa_to_sheet([
    [title],
    [`Generated: ${new Date().toLocaleString()}`],
    columns.map((column) => column.label),
    ...rows.map((row) => columns.map((column) => safeSpreadsheetValue(column.value(row))))
  ]);
  worksheet['!cols'] = columns.map((column) => ({ wch: column.width || Math.max(14, column.label.length + 2) }));
  worksheet['!autofilter'] = { ref: `A3:${XLSX.utils.encode_col(columns.length - 1)}${rows.length + 3}` };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, filename, { compression: true });
};

export const exportToPDF = ({ filename, title, subtitle, columns, rows }) => {
  if (!rows.length) throw new Error('There are no records to export.');
  const doc = new jsPDF({ orientation: columns.length > 7 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(16);
  doc.text(title, 14, 16);
  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text(subtitle || `Generated: ${new Date().toLocaleString()}`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [columns.map((column) => column.label)],
    body: rows.map((row) => columns.map((column) => String(column.value(row) ?? ''))),
    theme: 'striped',
    styles: { fontSize: columns.length > 7 ? 7 : 8, cellPadding: 2, overflow: 'linebreak' },
    headStyles: { fillColor: [31, 78, 121], textColor: 255 },
    margin: { top: 28, right: 10, bottom: 15, left: 10 },
    didDrawPage: () => {
      const pageCount = doc.internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(`Page ${doc.internal.getCurrentPageInfo().pageNumber} of ${pageCount}`, doc.internal.pageSize.getWidth() - 30, doc.internal.pageSize.getHeight() - 7);
    }
  });
  doc.save(filename);
};
