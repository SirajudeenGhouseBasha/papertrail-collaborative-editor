import React, { useState } from 'react';
import { exportDocument } from '../export/exporters.ts';
import type { DocumentRecord } from '../types.ts';

export interface ExportMenuProps {
  document: Pick<DocumentRecord, 'title' | 'content' | 'updatedAt' | 'revision'>;
  canExport: boolean;
}

export function ExportMenu({ document: doc, canExport }: ExportMenuProps) {
  const [status, setStatus] = useState<string>('');

  function downloadMarkdown() {
    const artifact = exportDocument(doc, 'markdown');
    const blob = new Blob([artifact.content], { type: artifact.mimeType });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = artifact.filename;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatus(`Downloaded ${artifact.filename}`);
  }

  function exportPrintablePdf() {
    const artifact = exportDocument(doc, 'html-pdf');
    const popup = window.open('', '_blank', 'noopener,noreferrer');
    if (!popup) {
      setStatus('Popup blocked. Allow popups to print or save as PDF.');
      return;
    }
    popup.document.open();
    popup.document.write(artifact.content);
    popup.document.close();
    popup.focus();
    popup.print();
    setStatus('Opened print view — choose "Save as PDF".');
  }

  return (
    <div className="cde-enh-panel" aria-label="Export document">
      <div className="cde-enh-header">
        <h3 className="cde-enh-title">Export</h3>
        <span className="cde-enh-muted">Rev {doc.revision}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="cde-enh-btn cde-enh-btn-primary"
          disabled={!canExport}
          onClick={downloadMarkdown}
        >
          Export Markdown (.md)
        </button>
        <button
          type="button"
          className="cde-enh-btn"
          disabled={!canExport}
          onClick={exportPrintablePdf}
        >
          Export PDF (Print)
        </button>
      </div>
      {status && (
        <span className="cde-enh-muted" role="status" aria-live="polite">
          {status}
        </span>
      )}
    </div>
  );
}
