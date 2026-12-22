import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  Loader2,
  Pin,
  Plus,
  Search,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { LanguageCode, NoteItem } from '../types';
import { exportAsPdf, exportAsText } from '../lib/exportDocs';

interface NotesViewProps {
  notes: NoteItem[];
  language: LanguageCode;
  onAddNote: (note: { title: string; content: string; category: string; pinned: boolean; isChecklist: boolean }) => Promise<void>;
  onUpdateNote: (id: string, patch: { title: string; content: string; category: string; pinned: boolean; isChecklist: boolean }) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
}

export const NotesView: React.FC<NotesViewProps> = ({
  notes,
  language,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(notes[0]?.id || null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('Personal');
  const [isChecklist, setIsChecklist] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creatingNew, setCreatingNew] = useState(true);

  const selectedNote = useMemo(() => notes.find((n) => n.id === selectedId) || null, [notes, selectedId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...notes]
      .filter((n) => (q ? n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q) : true))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [notes, search]);

  const openNew = () => {
    setCreatingNew(true);
    setSelectedId(null);
    setTitle('');
    setContent('');
    setCategory('Personal');
    setIsChecklist(false);
  };

  const openExisting = (n: NoteItem) => {
    setCreatingNew(false);
    setSelectedId(n.id);
    setTitle(n.title);
    setContent(n.content);
    setCategory(n.category);
    setIsChecklist(n.isChecklist);
  };

  const handleSave = async () => {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      if (creatingNew || !selectedNote) {
        await onAddNote({
          title: title.trim(),
          content,
          category,
          pinned: false,
          isChecklist,
        });
        openNew();
      } else {
        await onUpdateNote(selectedNote.id, {
          title: title.trim(),
          content,
          category,
          pinned: selectedNote.pinned,
          isChecklist,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const runAiAssist = async (action: 'summarize' | 'expand' | 'translate' | 'tasks') => {
    if (!content.trim() || aiBusy) return;
    setAiBusy(true);
    try {
      const targetLang = language === 'auto' ? 'en' : language;
      const res = await fetch('/api/ai/note-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, action, language: targetLang }),
      });
      const data = (await res.json()) as { text?: string };
      if (data.text) {
        setContent((prev) => `${prev}\n\n---\n${data.text}`);
      }
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
            Notes & Tasks
          </h1>
          <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
            Write notes, checklists, and organize ideas with AI summaries and PDF export.
          </p>
        </div>
        <button
          onClick={openNew}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
        >
          <Plus className="h-4 w-4" /> New Note
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Note List */}
        <div className="lg:col-span-4 rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] overflow-hidden flex flex-col max-h-[580px]">
          <div className="p-3 border-b border-[#E4E6EE] dark:border-[#252A3D] relative">
            <Search className="h-4 w-4 text-[#5C6275] absolute left-6 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes…"
              className="w-full rounded-xl bg-[#F7F7FA] dark:bg-[#0C0E16] pl-9 pr-3 py-2 text-sm focus:outline-none"
            />
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
            {filtered.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#5C6275] dark:text-[#939AB3]">
                No notes yet. Write your first note on the right!
              </p>
            ) : (
              filtered.map((n) => (
                <button
                  key={n.id}
                  onClick={() => openExisting(n)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer ${
                    !creatingNew && selectedId === n.id
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <p className="font-display text-sm font-semibold text-[#141724] dark:text-[#F1F3F9] truncate">
                    {n.pinned ? '★ ' : ''}{n.title}
                  </p>
                  <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] line-clamp-2">
                    {n.content || 'Empty note'}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#5C6275]/80 dark:text-[#939AB3]/80">
                    {n.category}{n.isChecklist ? ' · checklist' : ''}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Editor */}
        <div className="lg:col-span-8 rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              placeholder="Note title…"
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-4 py-2.5 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2.5 text-sm"
            >
              <option value="Personal">Personal</option>
              <option value="Work">Work</option>
              <option value="Ideas">Ideas</option>
              <option value="Shopping">Shopping</option>
              <option value="Tasks">Tasks</option>
            </select>
          </div>

          <textarea
            rows={12}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={15000}
            placeholder="Write anything in বাংলা, हिन्दी, or English…"
            className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] p-4 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => runAiAssist('summarize')}
                disabled={!content.trim() || aiBusy}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {aiBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
                Summarize
              </button>
              <button
                onClick={() => runAiAssist('tasks')}
                disabled={!content.trim() || aiBusy}
                className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Extract Tasks
              </button>
              <button
                onClick={() => runAiAssist('translate')}
                disabled={!content.trim() || aiBusy}
                className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Translate
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#5C6275] ml-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isChecklist}
                  onChange={(e) => setIsChecklist(e.target.checked)}
                  className="accent-indigo-600"
                />
                Checklist
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedNote && !creatingNew && (
                <>
                  <button
                    onClick={() =>
                      onUpdateNote(selectedNote.id, {
                        title: selectedNote.title,
                        content: selectedNote.content,
                        category: selectedNote.category,
                        pinned: !selectedNote.pinned,
                        isChecklist: selectedNote.isChecklist,
                      })
                    }
                    className={`p-2 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] cursor-pointer ${
                      selectedNote.pinned ? 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/50' : ''
                    }`}
                    aria-label="Pin note"
                  >
                    <Pin className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => exportAsPdf(title || selectedNote.title, content)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-2.5 py-1.5 text-xs cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                  <button
                    onClick={() => exportAsText(title || selectedNote.title, content)}
                    className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-2.5 py-1.5 text-xs cursor-pointer"
                  >
                    TXT
                  </button>
                  <button
                    onClick={async () => {
                      await onDeleteNote(selectedNote.id);
                      openNew();
                    }}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    aria-label="Delete note"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
              <button
                onClick={handleSave}
                disabled={!title.trim() || saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                {saving ? 'Saving…' : creatingNew ? 'Create Note' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
