import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Link from '@tiptap/extension-link';
import Typography from '@tiptap/extension-typography';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import {
  ArrowUpRight,
  CheckSquare,
  Code2,
  Eye,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Link2,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Share2,
  Tag,
  X,
} from 'lucide-react';
import { api, type Note, type NoteLinksResponse, type NoteSummary } from '../../api/client';
import { htmlToMarkdown, markdownToHtml } from '../../lib/markdown';
import { WikilinkExtension } from './WikilinkExtension';

interface NoteEditorProps {
  note: Note;
  userName: string;
  shareToken?: string;
  dark: boolean;
  onSave: (payload: {
    title: string;
    content: string;
    tags: string[];
    properties: Record<string, unknown>;
  }) => Promise<void>;
  onOpenShare?: () => void;
  onNavigateNote?: (path: string) => void;
}

const CURSOR_COLORS = ['#6366f1', '#ec4899', '#10b981', '#f59e0b', '#06b6d4', '#8b5cf6'];

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
}

interface SlashCommandItem {
  label: string;
  description: string;
  icon: React.ReactNode;
  run: () => void;
}

export const NoteEditor: React.FC<NoteEditorProps> = ({
  note,
  userName,
  shareToken,
  dark,
  onSave,
  onOpenShare,
  onNavigateNote,
}) => {
  const isReadOnly = note.access === 'viewer';

  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState<string[]>(note.tags);
  const [newTag, setNewTag] = useState('');
  const [properties, setProperties] = useState<Record<string, unknown>>(note.properties);
  const [newPropKey, setNewPropKey] = useState('');
  const [newPropVal, setNewPropVal] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [peers, setPeers] = useState<Array<{ name: string; color: string }>>([]);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [linksData, setLinksData] = useState<NoteLinksResponse>({ backlinks: [], outgoing: [] });
  const [allNotes, setAllNotes] = useState<NoteSummary[]>([]);
  const [wikiSuggest, setWikiSuggest] = useState<{
    query: string;
    from: number;
    to: number;
    top: number;
    left: number;
  } | null>(null);
  const [wikiIndex, setWikiIndex] = useState(0);

  const allNotesRef = useRef<NoteSummary[]>([]);
  allNotesRef.current = allNotes;
  const onNavigateRef = useRef(onNavigateNote);
  onNavigateRef.current = onNavigateNote;

  useEffect(() => {
    if (shareToken) return;
    api
      .listNotes()
      .then((res) => setAllNotes(res.notes))
      .catch(() => {});
  }, [note.path, note.updatedAt, shareToken]);

  useEffect(() => {
    if (shareToken) return;
    api
      .getNoteLinks(note.path)
      .then(setLinksData)
      .catch(() => setLinksData({ backlinks: [], outgoing: [] }));
  }, [note.path, note.updatedAt, shareToken]);

  const resolveAndNavigateWikilink = (rawTarget: string) => {
    const key = rawTarget.replace(/\.md$/i, '').trim().toLowerCase();
    const notes = allNotesRef.current;
    const found = notes.find((n) => {
      const pathNoExt = n.path.replace(/\.md$/i, '').toLowerCase();
      const baseName = (n.path.split('/').pop() ?? n.path).replace(/\.md$/i, '').toLowerCase();
      return (
        pathNoExt === key ||
        baseName === key ||
        n.title.trim().toLowerCase() === key
      );
    });
    if (found) {
      onNavigateRef.current?.(found.path);
    }
  };

  const hydratedRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const userColor = useMemo(() => pickColor(userName), [userName]);

  // Create isolated Y.Doc + WebsocketProvider per note path
  const collab = useMemo(() => {
    const doc = new Y.Doc();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsBase = `${protocol}//${window.location.host}/ws/collab`;
    const params: Record<string, string> = { path: note.path };
    if (shareToken) params.shareToken = shareToken;

    const provider = new WebsocketProvider(wsBase, '', doc, { params });
    return { doc, provider };
  }, [note.path, shareToken]);

  useEffect(() => {
    hydratedRef.current = false;
    setTitle(note.title);
    setTags(note.tags);
    setProperties(note.properties);
  }, [note.path]);

  // Track connected collaborators via Yjs Awareness
  useEffect(() => {
    const awareness = collab.provider.awareness;
    awareness.setLocalStateField('user', { name: userName, color: userColor });

    const updatePeers = () => {
      const list: Array<{ name: string; color: string }> = [];
      awareness.getStates().forEach((state, clientId) => {
        if (clientId !== awareness.clientID && state.user) {
          list.push(state.user as { name: string; color: string });
        }
      });
      setPeers(list);
    };

    awareness.on('change', updatePeers);
    updatePeers();

    return () => {
      awareness.off('change', updatePeers);
      collab.provider.destroy();
      collab.doc.destroy();
    };
  }, [collab, userName, userColor]);

  const scheduleSave = (override?: {
    title?: string;
    tags?: string[];
    properties?: Record<string, unknown>;
    html?: string;
  }) => {
    if (isReadOnly) return;
    setSaveState('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

    saveTimerRef.current = setTimeout(async () => {
      const currentHtml = override?.html ?? editor?.getHTML() ?? '';
      const markdown = htmlToMarkdown(currentHtml);
      try {
        await onSave({
          title: override?.title ?? title,
          content: markdown,
          tags: override?.tags ?? tags,
          properties: override?.properties ?? properties,
        });
      } finally {
        setSaveState('saved');
      }
    }, 650);
  };

  const editor = useEditor(
    {
      editable: !isReadOnly,
      extensions: [
        StarterKit.configure({ history: false }),
        Placeholder.configure({
          placeholder: isReadOnly
            ? 'Nota en modo de solo lectura'
            : 'Escribe algo o pulsa "/" para insertar un bloque...',
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Link.configure({ openOnClick: false }),
        Typography,
        WikilinkExtension.configure({
          onClickLink: (target) => resolveAndNavigateWikilink(target),
        }),
        Collaboration.configure({ document: collab.doc }),
        CollaborationCursor.configure({
          provider: collab.provider,
          user: { name: userName, color: userColor },
        }),
      ],
      editorProps: {
        handleKeyDown: (_view, event) => {
          if (wikiSuggestRef.current) {
            const suggestions = filteredWikiNotesRef.current;
            if (event.key === 'Escape') {
              setWikiSuggest(null);
              return true;
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setWikiIndex((i) => (suggestions.length ? (i + 1) % suggestions.length : 0));
              return true;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setWikiIndex((i) =>
                suggestions.length ? (i - 1 + suggestions.length) % suggestions.length : 0
              );
              return true;
            }
            if (event.key === 'Enter' && suggestions.length > 0) {
              event.preventDefault();
              const chosen = suggestions[wikiIndexRef.current] ?? suggestions[0];
              if (chosen) insertSelectedWikilinkRef.current(chosen);
              return true;
            }
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        const { from } = ed.state.selection;
        // Detect [[ wikilink autocomplete trigger in current line
        const textBeforeLine = ed.state.doc.textBetween(Math.max(0, from - 60), from, '\n');
        const wikiMatch = !isReadOnly ? textBeforeLine.match(/\[\[([^[\]\n]*)$/) : null;
        if (wikiMatch) {
          const query = wikiMatch[1];
          const matchFrom = from - wikiMatch[0].length;
          const coords = ed.view.coordsAtPos(from);
          setWikiSuggest({
            query,
            from: matchFrom,
            to: from,
            top: coords.bottom + 6,
            left: Math.min(coords.left, window.innerWidth - 300),
          });
          setWikiIndex(0);
          setSlashOpen(false);
        } else {
          setWikiSuggest(null);
          const textBefore = ed.state.doc.textBetween(Math.max(0, from - 2), from, '\n');
          if (!isReadOnly && (textBefore === '/' || textBefore.endsWith(' /') || textBefore.endsWith('\n/'))) {
            setSlashOpen(true);
            setSlashIndex(0);
          } else if (slashOpen) {
            setSlashOpen(false);
          }
        }
        if (hydratedRef.current) {
          scheduleSave({ html: ed.getHTML() });
        }
      },
    },
    [collab, isReadOnly]
  );

  // Hydrate initial Markdown into Y.Doc once synced if the shared Y.Doc is empty
  useEffect(() => {
    if (!editor) return;
    const hydrateIfEmpty = () => {
      if (hydratedRef.current) return;
      const fragment = collab.doc.getXmlFragment('default');
      if (fragment.length === 0 && note.content.trim().length > 0) {
        editor.commands.setContent(markdownToHtml(note.content), false);
      }
      hydratedRef.current = true;
    };

    if (collab.provider.synced) {
      hydrateIfEmpty();
    } else {
      const onSync = (isSynced: boolean) => {
        if (isSynced) hydrateIfEmpty();
      };
      collab.provider.on('sync', onSync);
      const fallback = setTimeout(hydrateIfEmpty, 450);
      return () => {
        collab.provider.off('sync', onSync);
        clearTimeout(fallback);
      };
    }
  }, [editor, collab, note.content]);

  const filteredWikiNotes = useMemo(() => {
    if (!wikiSuggest) return [];
    const q = wikiSuggest.query.trim().toLowerCase();
    return allNotes
      .filter((n) => n.path !== note.path)
      .filter(
        (n) =>
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.path.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [wikiSuggest, allNotes, note.path]);

  const insertSelectedWikilink = (targetNote: NoteSummary) => {
    if (!editor || !wikiSuggest) return;
    const target = targetNote.path.replace(/\.md$/i, '');
    editor
      .chain()
      .focus()
      .deleteRange({ from: wikiSuggest.from, to: wikiSuggest.to })
      .insertWikilink({ target, label: targetNote.title })
      .run();
    setWikiSuggest(null);
  };

  const wikiSuggestRef = useRef(wikiSuggest);
  wikiSuggestRef.current = wikiSuggest;
  const filteredWikiNotesRef = useRef(filteredWikiNotes);
  filteredWikiNotesRef.current = filteredWikiNotes;
  const wikiIndexRef = useRef(wikiIndex);
  wikiIndexRef.current = wikiIndex;
  const insertSelectedWikilinkRef = useRef(insertSelectedWikilink);
  insertSelectedWikilinkRef.current = insertSelectedWikilink;

  const removeTrailingSlash = () => {
    if (!editor) return;
    const { from } = editor.state.selection;
    if (from > 0) {
      const prevChar = editor.state.doc.textBetween(from - 1, from);
      if (prevChar === '/') {
        editor.chain().focus().deleteRange({ from: from - 1, to: from }).run();
      }
    }
  };

  const slashCommands: SlashCommandItem[] = useMemo(() => {
    if (!editor) return [];
    const wrap = (fn: () => void) => () => {
      removeTrailingSlash();
      fn();
      setSlashOpen(false);
    };
    return [
      {
        label: 'Título 1',
        description: 'Encabezado principal grande',
        icon: <Heading1 className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleHeading({ level: 1 }).run()),
      },
      {
        label: 'Título 2',
        description: 'Subtítulo de sección',
        icon: <Heading2 className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleHeading({ level: 2 }).run()),
      },
      {
        label: 'Título 3',
        description: 'Encabezado pequeño',
        icon: <Heading3 className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleHeading({ level: 3 }).run()),
      },
      {
        label: 'Lista con viñetas',
        description: 'Lista simple sin orden',
        icon: <List className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleBulletList().run()),
      },
      {
        label: 'Lista numerada',
        description: 'Pasos ordenados',
        icon: <ListOrdered className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleOrderedList().run()),
      },
      {
        label: 'Lista de tareas',
        description: 'Checkboxes interactivos',
        icon: <CheckSquare className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleTaskList().run()),
      },
      {
        label: 'Cita',
        description: 'Bloque de cita destacada',
        icon: <Quote className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleBlockquote().run()),
      },
      {
        label: 'Bloque de código',
        description: 'Código con formato monoespaciado',
        icon: <Code2 className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().toggleCodeBlock().run()),
      },
      {
        label: 'Separador',
        description: 'Línea divisoria horizontal',
        icon: <Minus className="h-4 w-4" />,
        run: wrap(() => editor.chain().focus().setHorizontalRule().run()),
      },
    ];
  }, [editor]);

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTag.trim().replace(/^#/, '');
    if (!cleaned || tags.includes(cleaned)) return;
    const next = [...tags, cleaned];
    setTags(next);
    setNewTag('');
    scheduleSave({ tags: next });
  };

  const handleRemoveTag = (tag: string) => {
    const next = tags.filter((t) => t !== tag);
    setTags(next);
    scheduleSave({ tags: next });
  };

  const handleAddProperty = (e: React.FormEvent) => {
    e.preventDefault();
    const key = newPropKey.trim();
    if (!key) return;
    const next = { ...properties, [key]: newPropVal.trim() };
    setProperties(next);
    setNewPropKey('');
    setNewPropVal('');
    scheduleSave({ properties: next });
  };

  const handleRemoveProperty = (key: string) => {
    const next = { ...properties };
    delete next[key];
    setProperties(next);
    scheduleSave({ properties: next });
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      {/* Top Bar */}
      <header
        className={`h-12 px-5 border-b flex items-center justify-between gap-4 shrink-0 ${
          dark ? 'border-zinc-800 bg-zinc-950/70' : 'border-zinc-200 bg-white/80'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 text-xs text-zinc-500">
          <span className="truncate font-mono">{note.path}</span>
          {isReadOnly && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-medium">
              <Eye className="h-3 w-3" /> Solo lectura
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {/* Active Collaborators */}
          {peers.length > 0 && (
            <div className="flex items-center -space-x-1.5" title="Editando en tiempo real">
              {peers.map((peer, idx) => (
                <div
                  key={`${peer.name}-${idx}`}
                  style={{ backgroundColor: peer.color }}
                  className="h-6 w-6 rounded-full ring-2 ring-zinc-950 flex items-center justify-center text-[10px] font-bold text-white"
                  title={peer.name}
                >
                  {peer.name.slice(0, 2).toUpperCase()}
                </div>
              ))}
            </div>
          )}

          {!isReadOnly && (
            <span className="text-xs text-zinc-500">
              {saveState === 'saving' ? 'Guardando...' : 'Guardado'}
            </span>
          )}

          {onOpenShare && note.access === 'owner' && (
            <button
              type="button"
              onClick={onOpenShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" />
              Compartir
            </button>
          )}
        </div>
      </header>

      {/* Main Editor Canvas */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-8 py-10 space-y-5 relative">
          {/* Note Title */}
          <input
            type="text"
            value={title}
            disabled={isReadOnly}
            onChange={(e) => {
              setTitle(e.target.value);
              scheduleSave({ title: e.target.value });
            }}
            placeholder="Sin título"
            className="w-full text-3xl font-bold tracking-tight bg-transparent focus:outline-none placeholder:text-zinc-600"
          />

          {/* Frontmatter Tags & Properties */}
          <div
            className={`rounded-xl border p-3 space-y-2.5 text-xs ${
              dark
                ? 'border-zinc-800/80 bg-zinc-900/40'
                : 'border-zinc-200 bg-zinc-50'
            }`}
          >
            {/* Tags Row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-zinc-500 mr-1">
                <Tag className="h-3 w-3" /> Etiquetas:
              </span>
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-400"
                >
                  #{tag}
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="hover:text-red-400 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </span>
              ))}
              {!isReadOnly && (
                <form onSubmit={handleAddTag} className="inline-flex items-center">
                  <input
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="+ etiqueta"
                    className="w-24 bg-transparent px-1.5 py-0.5 rounded focus:outline-none focus:bg-zinc-800/50 text-xs"
                  />
                </form>
              )}
            </div>

            {/* Custom YAML Properties */}
            <div className="flex flex-wrap items-center gap-2">
              {Object.entries(properties).map(([key, value]) => (
                <span
                  key={key}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
                    dark
                      ? 'border-zinc-800 bg-zinc-950/60 text-zinc-300'
                      : 'border-zinc-200 bg-white text-zinc-700'
                  }`}
                >
                  <span className="text-zinc-500">{key}:</span>
                  <span>{String(value)}</span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemoveProperty(key)}
                      className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </span>
              ))}
              {!isReadOnly && (
                <form onSubmit={handleAddProperty} className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={newPropKey}
                    onChange={(e) => setNewPropKey(e.target.value)}
                    placeholder="propiedad"
                    className="w-20 bg-transparent px-1.5 py-0.5 rounded focus:outline-none focus:bg-zinc-800/50"
                  />
                  <input
                    type="text"
                    value={newPropVal}
                    onChange={(e) => setNewPropVal(e.target.value)}
                    placeholder="valor"
                    className="w-20 bg-transparent px-1.5 py-0.5 rounded focus:outline-none focus:bg-zinc-800/50"
                  />
                  {newPropKey.trim() && (
                    <button
                      type="submit"
                      className="p-0.5 rounded bg-indigo-600 text-white cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  )}
                </form>
              )}
            </div>
          </div>

          {/* Slash Command Popover */}
          {slashOpen && (
            <div
              className="z-30 w-72 rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-100 shadow-2xl p-1.5 space-y-0.5"
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSlashOpen(false);
                else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashIndex((i) => (i + 1) % slashCommands.length);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashIndex((i) => (i - 1 + slashCommands.length) % slashCommands.length);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  slashCommands[slashIndex]?.run();
                }
              }}
            >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Insertar bloque
              </div>
              {slashCommands.map((cmd, idx) => (
                <button
                  key={cmd.label}
                  type="button"
                  onClick={cmd.run}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-xs transition cursor-pointer ${
                    idx === slashIndex ? 'bg-indigo-600/25 text-indigo-200' : 'hover:bg-zinc-800'
                  }`}
                >
                  <span className="text-indigo-400">{cmd.icon}</span>
                  <div>
                    <div className="font-medium">{cmd.label}</div>
                    <div className="text-[10px] text-zinc-400">{cmd.description}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* TipTap Editor */}
          <EditorContent editor={editor} />

          {/* Floating [[ Wikilink Autocomplete Popover */}
          {wikiSuggest && (
            <div
              style={{ top: wikiSuggest.top, left: wikiSuggest.left }}
              className="fixed z-50 w-72 rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-100 shadow-2xl p-1.5 space-y-0.5"
            >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center justify-between">
                <span>Enlazar página</span>
                <span className="font-mono text-zinc-600">↑↓ · Enter</span>
              </div>
              {filteredWikiNotes.length > 0 ? (
                filteredWikiNotes.map((item, idx) => (
                  <button
                    key={item.path}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertSelectedWikilink(item);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition cursor-pointer ${
                      idx === wikiIndex ? 'bg-indigo-600/25 text-indigo-200' : 'hover:bg-zinc-800'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{item.title}</div>
                      <div className="text-[10px] text-zinc-500 truncate">{item.path}</div>
                    </div>
                  </button>
                ))
              ) : (
                <div className="px-2.5 py-2 text-xs text-zinc-500">
                  {wikiSuggest.query.trim()
                    ? `No hay coincidencias para «${wikiSuggest.query}»`
                    : 'No hay otras páginas para enlazar'}
                </div>
              )}
            </div>
          )}

          {/* Wikilinks & Backlinks Panel */}
          {!shareToken && (linksData.outgoing.length > 0 || linksData.backlinks.length > 0) && (
            <div
              className={`mt-10 pt-6 border-t space-y-4 text-xs ${
                dark ? 'border-zinc-800' : 'border-zinc-200'
              }`}
            >
              {linksData.outgoing.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    Enlaces en esta nota ({linksData.outgoing.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {linksData.outgoing.map((link) => (
                      <button
                        key={link.rawTarget}
                        type="button"
                        disabled={!link.resolvedPath || !onNavigateNote}
                        onClick={() => link.resolvedPath && onNavigateNote?.(link.resolvedPath)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition ${
                          link.exists
                            ? 'border-indigo-500/30 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 cursor-pointer'
                            : 'border-zinc-800 bg-zinc-900/40 text-zinc-500 cursor-default'
                        }`}
                      >
                        [[{link.resolvedTitle ?? link.rawTarget}]]
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {linksData.backlinks.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5" />
                    Backlinks ({linksData.backlinks.length})
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {linksData.backlinks.map((bl) => (
                      <button
                        key={bl.sourcePath}
                        type="button"
                        onClick={() => onNavigateNote?.(bl.sourcePath)}
                        className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                          dark
                            ? 'border-zinc-800 bg-zinc-900/40 hover:border-indigo-500/40'
                            : 'border-zinc-200 bg-zinc-50 hover:border-indigo-400'
                        }`}
                      >
                        <div className="font-medium text-indigo-400">{bl.sourceTitle}</div>
                        <div className="text-[11px] text-zinc-500 line-clamp-2 mt-1">
                          {bl.excerpt || bl.sourcePath}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
