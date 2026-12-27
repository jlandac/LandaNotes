import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Kanban, Plus, Search, Table2 } from 'lucide-react';
import { api, type NoteSummary } from '../../api/client';

interface DatabaseViewProps {
  mode: 'table' | 'kanban';
  dark: boolean;
  onModeChange: (mode: 'table' | 'kanban') => void;
  onSelectNote: (path: string) => void;
  onCreateNote: () => void;
}

const DEFAULT_STATUS_COLUMNS = ['Sin estado', 'pendiente', 'en progreso', 'activo', 'completado'];

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  mode,
  dark,
  onModeChange,
  onSelectNote,
  onCreateNote,
}) => {
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [filter, setFilter] = useState('');
  const [groupProp, setGroupProp] = useState('status');
  const [draggedPath, setDraggedPath] = useState<string | null>(null);

  const loadNotes = async () => {
    const res = await api.listNotes();
    setNotes(res.notes);
  };

  useEffect(() => {
    void loadNotes();
  }, []);

  // Discover all custom YAML property keys across notes
  const propertyKeys = useMemo(() => {
    const keys = new Set<string>(['status']);
    for (const n of notes) {
      for (const k of Object.keys(n.properties ?? {})) keys.add(k);
    }
    return Array.from(keys);
  }, [notes]);

  const filteredNotes = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.path.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)) ||
        JSON.stringify(n.properties).toLowerCase().includes(q)
    );
  }, [notes, filter]);

  const updateNoteProperty = async (note: NoteSummary, key: string, value: string) => {
    const nextProps = { ...note.properties };
    if (!value || value === 'Sin estado') {
      delete nextProps[key];
    } else {
      nextProps[key] = value;
    }
    await api.updateNote({
      path: note.path,
      properties: nextProps,
    });
    await loadNotes();
  };

  // Kanban columns derived from default statuses + any custom values found
  const kanbanColumns = useMemo(() => {
    const cols = new Set<string>(groupProp === 'status' ? DEFAULT_STATUS_COLUMNS : ['Sin estado']);
    for (const n of filteredNotes) {
      const val = n.properties[groupProp];
      if (val !== undefined && String(val).trim()) {
        cols.add(String(val).trim());
      }
    }
    return Array.from(cols);
  }, [filteredNotes, groupProp]);

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      {/* Header */}
      <header
        className={`h-12 px-5 border-b flex items-center justify-between gap-4 shrink-0 ${
          dark ? 'border-zinc-800 bg-zinc-950/70' : 'border-zinc-200 bg-white/80'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center p-0.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs">
            <button
              type="button"
              onClick={() => onModeChange('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition cursor-pointer ${
                mode === 'table' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" /> Tabla
            </button>
            <button
              type="button"
              onClick={() => onModeChange('kanban')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition cursor-pointer ${
                mode === 'kanban' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Kanban className="h-3.5 w-3.5" /> Kanban
            </button>
          </div>

          {mode === 'kanban' && (
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <span>Agrupar por:</span>
              <select
                value={groupProp}
                onChange={(e) => setGroupProp(e.target.value)}
                className={`px-2 py-1 rounded-lg border text-xs ${
                  dark
                    ? 'bg-zinc-900 border-zinc-800 text-zinc-200'
                    : 'bg-white border-zinc-200 text-zinc-800'
                }`}
              >
                {propertyKeys.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filtrar notas..."
              className={`pl-8 pr-3 py-1 rounded-lg text-xs border focus:outline-none focus:border-indigo-500 ${
                dark
                  ? 'bg-zinc-900 border-zinc-800 text-zinc-200'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-800'
              }`}
            />
          </div>
          <button
            type="button"
            onClick={onCreateNote}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Nueva nota
          </button>
        </div>
      </header>

      {/* Body */}
      {mode === 'table' ? (
        <div className="flex-1 overflow-auto p-6">
          <div
            className={`rounded-xl border overflow-hidden ${
              dark ? 'border-zinc-800 bg-zinc-900/40' : 'border-zinc-200 bg-white'
            }`}
          >
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr
                  className={`border-b text-xs uppercase tracking-wider text-zinc-500 ${
                    dark ? 'border-zinc-800 bg-zinc-900/80' : 'border-zinc-200 bg-zinc-50'
                  }`}
                >
                  <th className="py-2.5 px-4 font-semibold">Nota</th>
                  <th className="py-2.5 px-4 font-semibold">Carpeta</th>
                  <th className="py-2.5 px-4 font-semibold">Etiquetas</th>
                  {propertyKeys.slice(0, 3).map((k) => (
                    <th key={k} className="py-2.5 px-4 font-semibold">
                      {k}
                    </th>
                  ))}
                  <th className="py-2.5 px-4 font-semibold">Actualizada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filteredNotes.map((note) => (
                  <tr
                    key={note.path}
                    className={`transition ${
                      dark ? 'hover:bg-zinc-800/40' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => onSelectNote(note.path)}
                        className="inline-flex items-center gap-2 font-medium hover:text-indigo-400 cursor-pointer text-left"
                      >
                        <FileText className="h-4 w-4 text-indigo-400 shrink-0" />
                        <span>{note.title}</span>
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-zinc-500 font-mono">
                      {note.folder || '/'}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex flex-wrap gap-1">
                        {note.tags.map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded-full text-[11px] bg-indigo-500/15 text-indigo-400"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    </td>
                    {propertyKeys.slice(0, 3).map((k) => (
                      <td key={k} className="py-2.5 px-4">
                        <input
                          type="text"
                          disabled={note.access === 'viewer'}
                          defaultValue={String(note.properties[k] ?? '')}
                          placeholder="—"
                          onBlur={(e) => {
                            const nextVal = e.target.value.trim();
                            const curVal = String(note.properties[k] ?? '');
                            if (nextVal !== curVal) {
                              void updateNoteProperty(note, k, nextVal);
                            }
                          }}
                          className="w-28 bg-transparent px-1.5 py-0.5 rounded text-xs border border-transparent hover:border-zinc-700 focus:border-indigo-500 focus:outline-none"
                        />
                      </td>
                    ))}
                    <td className="py-2.5 px-4 text-xs text-zinc-500">
                      {new Date(note.updatedAt).toLocaleDateString('es-ES')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-x-auto p-6">
          <div className="flex gap-4 h-full min-w-max">
            {kanbanColumns.map((col) => {
              const colNotes = filteredNotes.filter((n) => {
                const raw = n.properties[groupProp];
                const val = raw !== undefined && String(raw).trim() ? String(raw).trim() : 'Sin estado';
                return val === col;
              });

              return (
                <div
                  key={col}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (!draggedPath) return;
                    const note = notes.find((n) => n.path === draggedPath);
                    setDraggedPath(null);
                    if (note && note.access !== 'viewer') {
                      void updateNoteProperty(note, groupProp, col);
                    }
                  }}
                  className={`w-72 rounded-2xl border p-3 flex flex-col gap-2.5 ${
                    dark
                      ? 'border-zinc-800 bg-zinc-900/50'
                      : 'border-zinc-200 bg-zinc-50'
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      {col}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                      {colNotes.length}
                    </span>
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-2">
                    {colNotes.map((note) => (
                      <div
                        key={note.path}
                        draggable={note.access !== 'viewer'}
                        onDragStart={() => setDraggedPath(note.path)}
                        onClick={() => onSelectNote(note.path)}
                        className={`p-3 rounded-xl border cursor-pointer transition space-y-2 ${
                          dark
                            ? 'border-zinc-800 bg-zinc-950/80 hover:border-indigo-500/50'
                            : 'border-zinc-200 bg-white hover:border-indigo-400'
                        }`}
                      >
                        <div className="font-medium text-sm">{note.title}</div>
                        {note.excerpt && (
                          <p className="text-xs text-zinc-500 line-clamp-2">{note.excerpt}</p>
                        )}
                        {note.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {note.tags.map((t) => (
                              <span
                                key={t}
                                className="px-1.5 py-0.5 rounded-full text-[10px] bg-indigo-500/15 text-indigo-400"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
