import React from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';

export default function ExportMenu({ onExportExcel, onExportPDF, exporting = false }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }} aria-label="Export records">
      <button type="button" className="btn outline" onClick={onExportExcel} disabled={exporting}
        style={{ display: 'flex', alignItems: 'center', gap: 7 }} title="Export all filtered records to Excel">
        <FileSpreadsheet size={16} /> Excel
      </button>
      <button type="button" className="btn outline" onClick={onExportPDF} disabled={exporting}
        style={{ display: 'flex', alignItems: 'center', gap: 7 }} title="Export all filtered records to PDF">
        <FileText size={16} /> PDF
      </button>
    </div>
  );
}
