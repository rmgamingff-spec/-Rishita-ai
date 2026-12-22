import { jsPDF } from 'jspdf';

function safeFileName(title: string, ext: string): string {
  const cleaned = title
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 60);
  return `${cleaned || 'rishita_document'}.${ext}`;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAsPdf(title: string, content: string) {
  const hasNonLatin = /[\u0900-\u09FF]/.test(title + content);

  if (hasNonLatin) {
    // Use hidden iframe print-to-PDF for full Bengali/Hindi Unicode glyph fidelity without popups
    const escapedTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const escapedBody = content.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>');
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapedTitle}</title>
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600&family=Noto+Sans+Devanagari:wght@400;600&family=Plus+Jakarta+Sans:wght@500;700&display=swap" rel="stylesheet">
        <style>body{font-family:'Plus Jakarta Sans','Noto Sans Bengali','Noto Sans Devanagari',sans-serif;padding:40px;color:#141724;line-height:1.7}h1{margin-bottom:20px;border-bottom:1px solid #e4e6ee;padding-bottom:12px}</style>
        </head><body><h1>${escapedTitle}</h1><div>${escapedBody}</div></body></html>`);
      frameDoc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 1500);
      }, 600);
      return;
    }
    iframe.remove();
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const margin = 48;
  const maxWidth = doc.internal.pageSize.getWidth() - margin * 2;
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  const titleLines = doc.splitTextToSize(title || 'Rishita Document', maxWidth) as string[];
  doc.text(titleLines, margin, margin + 12);

  let y = margin + 12 + titleLines.length * 24 + 8;
  doc.setDrawColor(220, 224, 234);
  doc.line(margin, y - 10, doc.internal.pageSize.getWidth() - margin, y - 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  const bodyLines = doc.splitTextToSize(content || '', maxWidth) as string[];

  for (const line of bodyLines) {
    if (y > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
    doc.text(line, margin, y);
    y += 16;
  }

  doc.save(safeFileName(title, 'pdf'));
}

export function exportAsWord(title: string, content: string) {
  const escapedTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escapedBody = content
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');

  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"
    xmlns:w="urn:schemas-microsoft-com:office:word"
    xmlns="http://www.w3.org/TR/REC-html40">
    <head><meta charset="utf-8"><title>${escapedTitle}</title></head>
    <body style="font-family:Calibri, 'Noto Sans Bengali', 'Noto Sans Devanagari', Arial, sans-serif; line-height:1.6;">
      <h1 style="color:#141724;">${escapedTitle}</h1>
      <p style="font-size:12pt; color:#23273a;">${escapedBody}</p>
    </body></html>`;

  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
  triggerDownload(blob, safeFileName(title, 'doc'));
}

export function exportAsExcelCsv(title: string, content: string) {
  // Prepend UTF-8 BOM so Microsoft Excel properly renders Bengali and Hindi scripts
  const blob = new Blob(['\ufeff', content], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, safeFileName(title, 'csv'));
}

export function exportAsText(title: string, content: string) {
  const blob = new Blob([`${title}\n\n${content}`], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, safeFileName(title, 'txt'));
}
