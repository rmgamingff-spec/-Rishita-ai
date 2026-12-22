import React, { useMemo, useState } from 'react';
import { Check, Pencil, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import type { MemoryItem } from '../types';

interface MemoryViewProps {
  memories: MemoryItem[];
  onAddMemory: (item: { category: MemoryItem['category']; content: string; pinned: boolean }) => Promise<void>;
  onUpdateMemory: (id: string, patch: { category: MemoryItem['category']; content: string; pinned: boolean }) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

const CATEGORIES: Array<{ value: 'all' | MemoryItem['category']; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'preference', label: 'Preferences' },
  { value: 'fact', label: 'Facts' },
  { value: 'instruction', label: 'Instructions' },
  { value: 'routine', label: 'Routines' },
];

export const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
}) => {
  const [filter, setFilter] = useState<'all' | MemoryItem['category']>('all');
  const [search, setSearch] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryItem['category']>('preference');
  const [newPinned, setNewPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryItem['category']>('fact');
  const [editPinned, setEditPinned] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...memories]
      .filter((m) => (filter === 'all' ? true : m.category === filter))
      .filter((m) => (q ? m.content.toLowerCase().includes(q) || m.category.toLowerCase().includes(q) : true))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [memories, filter, search]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim() || saving) return;
    setSaving(true);
    try {
      await onAddMemory({ category: newCategory, content: newContent.trim(), pinned: newPinned });
      setNewContent('');
      setNewPinned(false);
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (m: MemoryItem) => {
    setEditingId(m.id);
    setEditContent(m.content);
    setEditCategory(m.category);
    setEditPinned(m.pinned);
  };

  const saveEdit = async () => {
    if (!editingId || !editContent.trim()) return;
    await onUpdateMemory(editingId, {
      category: editCategory,
      content: editContent.trim(),
      pinned: editPinned,
    });
    setEditingId(null);
  };

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
          Personal Memory Vault
        </h1>
        <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
          Everything stored here is privately synced to your devices and recalled automatically in every conversation with Rishita.
        </p>
      </div>

      {/* Add Memory Form */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            maxLength={1500}
            placeholder="e.g., Always remind me gently in Bengali before morning meetings…"
            className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-4 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryItem['category'])}
            className="rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm text-[#141724] dark:text-[#F1F3F9] cursor-pointer"
          >
            <option value="preference">Preference</option>
            <option value="fact">Personal Fact</option>
            <option value="instruction">Instruction</option>
            <option value="routine">Routine</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-[#5C6275] dark:text-[#939AB3] cursor-pointer">
            <input
              type="checkbox"
              checked={newPinned}
              onChange={(e) => setNewPinned(e.target.checked)}
              className="rounded border-[#E4E6EE] accent-indigo-600"
            />
            Pin as high-priority always-active instruction
          </label>
          <button
            type="submit"
            disabled={!newContent.trim() || saving}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Save Memory
          </button>
        </div>
      </form>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#ECEEF5] dark:bg-[#1A1E2E] overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              onClick={() => setFilter(cat.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filter === cat.value
                  ? 'bg-white dark:bg-[#141724] text-[#141724] dark:text-[#F1F3F9] shadow-sm'
                  : 'text-[#5C6275] dark:text-[#939AB3] hover:text-[#141724] dark:hover:text-[#F1F3F9]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="h-4 w-4 text-[#5C6275] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search memories…"
            className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] pl-9 pr-3 py-2 text-sm text-[#141724] dark:text-[#F1F3F9] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>
      </div>

      {/* Memory List */}
      <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5C6275] dark:text-[#939AB3]">
            {memories.length === 0
              ? 'No memories saved yet. Add a preference or tell Rishita “Remember that…” in Chat.'
              : 'No memories match your search filter.'}
          </div>
        ) : (
          filtered.map((m) => (
            <div key={m.id} className="p-5">
              {editingId === m.id ? (
                <div className="space-y-3">
                  <textarea
                    rows={3}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    maxLength={1500}
                    className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] p-3 text-sm text-[#141724] dark:text-[#F1F3F9] focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as MemoryItem['category'])}
                        className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-2.5 py-1.5 text-xs"
                      >
                        <option value="preference">Preference</option>
                        <option value="fact">Fact</option>
                        <option value="instruction">Instruction</option>
                        <option value="routine">Routine</option>
                      </select>
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#5C6275] dark:text-[#939AB3] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editPinned}
                          onChange={(e) => setEditPinned(e.target.checked)}
                          className="accent-indigo-600"
                        />
                        Pinned
                      </label>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel
                      </button>
                      <button
                        onClick={saveEdit}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" /> Save
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-[#141724] dark:text-[#F1F3F9] leading-relaxed whitespace-pre-wrap">
                      {m.content}
                    </p>
                    <p className="mt-1.5 text-xs text-[#5C6275] dark:text-[#939AB3]">
                      {m.category} · source: {m.source}
                      {m.pinned ? ' · pinned' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() =>
                        onUpdateMemory(m.id, { category: m.category, content: m.content, pinned: !m.pinned })
                      }
                      aria-label={m.pinned ? 'Unpin memory' : 'Pin memory'}
                      className={`p-2 rounded-lg transition-colors cursor-pointer ${
                        m.pinned
                          ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50'
                          : 'text-[#5C6275] hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Pin className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => startEdit(m)}
                      aria-label="Edit memory"
                      className="p-2 rounded-lg text-[#5C6275] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => onDeleteMemory(m.id)}
                      aria-label="Delete memory"
                      className="p-2 rounded-lg text-[#5C6275] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
