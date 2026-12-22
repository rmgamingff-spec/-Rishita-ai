import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2, Save, Trash2, Upload, Wand2 } from 'lucide-react';
import type { DocumentItem, LanguageCode } from '../types';
import { exportAsExcelCsv, exportAsPdf, exportAsText, exportAsWord } from '../lib/exportDocs';

interface DocumentsViewProps {
  documents: DocumentItem[];
  language: LanguageCode;
  onSaveDoc: (doc: { title: string; docType: DocumentItem['docType']; content: string }) => Promise<void>;
  onDeleteDoc: (id: string) => Promise<void>;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  documents,
  language,
  onSaveDoc,
  onDeleteDoc,
}) => {
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<DocumentItem['docType']>('pdf');
  const [aiPrompt, setAiPrompt] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const targetLang = language === 'auto' ? 'en' : language;

  const callDocumentAi = async (
    mode: 'draft' | 'summarize' | 'qa' | 'translate' | 'excel',
    extra?: { attachmentBase64?: string; attachmentMimeType?: string }
  ) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          docType,
          prompt: aiPrompt,
          sourceText: content,
          language: targetLang,
          ...extra,
        }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Document AI failed.');
      if (data.text) setContent(data.text);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document processing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setTitle(file.name.replace(/\.[^.]+$/, ''));

    if (file.type === 'application/pdf' || file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onloadend = () => {
        callDocumentAi('summarize', {
          attachmentBase64: String(reader.result || ''),
          attachmentMimeType: file.type,
        });
      };
      reader.readAsDataURL(file);
    } else {
      const text = await file.text();
      setContent(text.slice(0, 38000));
    }
  };

  const handleSave = async () => {
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    try {
      await onSaveDoc({ title: title.trim(), docType, content });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
          Documents, PDF, Word & Excel Studio
        </h1>
        <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
          Upload documents to summarize or translate, draft letters and spreadsheets with Gemini, and export real PDF, Word (.doc), and Excel (.csv) files.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Saved Library */}
        <div className="lg:col-span-4 rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] overflow-hidden flex flex-col max-h-[640px]">
          <div className="px-4 py-3.5 border-b border-[#E4E6EE] dark:border-[#252A3D] flex items-center justify-between">
            <span className="font-display text-sm font-semibold">Saved Library</span>
            <span className="text-xs text-[#5C6275] tabular-nums">{documents.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
            {documents.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#5C6275] dark:text-[#939AB3]">
                No saved documents yet. Draft or upload one to keep it synced here.
              </p>
            ) : (
              documents.map((d) => (
                <div key={d.id} className="p-4 flex items-start justify-between gap-3">
                  <button
                    onClick={() => {
                      setTitle(d.title);
                      setDocType(d.docType);
                      setContent(d.content);
                    }}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <p className="text-sm font-medium text-[#141724] dark:text-[#F1F3F9] truncate">{d.title}</p>
                    <p className="mt-0.5 text-xs text-[#5C6275] uppercase">{d.docType}</p>
                  </button>
                  <button
                    onClick={() => onDeleteDoc(d.id)}
                    aria-label="Delete document"
                    className="p-1.5 rounded-lg text-[#5C6275] hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Workspace */}
        <div className="lg:col-span-8 rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={180}
              placeholder="Document title…"
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-4 py-2.5 text-sm font-medium"
            />
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as DocumentItem['docType'])}
              className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2.5 text-sm"
            >
              <option value="pdf">PDF Report</option>
              <option value="word">Word Document (.doc)</option>
              <option value="excel">Excel Spreadsheet (.csv)</option>
              <option value="note">Plain Text</option>
            </select>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.csv,.json,.pdf,image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3.5 py-2.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" /> Read File
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder={
                docType === 'excel'
                  ? 'Describe spreadsheet columns & rows (e.g., Monthly family budget)…'
                  : 'Ask Rishita to draft a letter, report, or answer a question about the content…'
              }
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm"
            />
            <button
              onClick={() => callDocumentAi(docType === 'excel' ? 'excel' : 'draft')}
              disabled={busy || !aiPrompt.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              Draft with AI
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <textarea
            rows={12}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={40000}
            placeholder="Document text or CSV rows appear here…"
            className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] p-4 text-sm leading-relaxed font-mono-tabular"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => callDocumentAi('summarize')}
                disabled={busy || !content.trim()}
                className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs disabled:opacity-50 cursor-pointer"
              >
                Summarize
              </button>
              <button
                onClick={() => callDocumentAi('translate')}
                disabled={busy || !content.trim()}
                className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs disabled:opacity-50 cursor-pointer"
              >
                Translate
              </button>
              {aiPrompt.trim() && content.trim() && (
                <button
                  onClick={() => callDocumentAi('qa')}
                  disabled={busy}
                  className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs disabled:opacity-50 cursor-pointer"
                >
                  Ask About Doc
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleSave}
                disabled={!title.trim() || !content.trim() || saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" /> Save
              </button>
              <button
                onClick={() => exportAsPdf(title || 'Rishita_Report', content)}
                disabled={!content.trim()}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> PDF
              </button>
              <button
                onClick={() => exportAsWord(title || 'Rishita_Document', content)}
                disabled={!content.trim()}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs disabled:opacity-50 cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" /> Word
              </button>
              <button
                onClick={() => exportAsExcelCsv(title || 'Rishita_Sheet', content)}
                disabled={!content.trim()}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs disabled:opacity-50 cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Excel CSV
              </button>
              <button
                onClick={() => exportAsText(title || 'Rishita_Note', content)}
                disabled={!content.trim()}
                className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs disabled:opacity-50 cursor-pointer"
              >
                TXT
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
