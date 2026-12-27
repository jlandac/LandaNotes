import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, FilePlus } from 'lucide-react';
import {
  api,
  type FolderTreeNode,
  type Note,
  type SharedItemSummary,
  type TagCount,
  type User,
} from './api/client';
import { AuthScreen } from './components/Auth/AuthScreen';
import { Sidebar, type WorkspaceView } from './components/Sidebar/Sidebar';
import { NoteEditor } from './components/Editor/NoteEditor';
import { ShareModal } from './components/ShareModal/ShareModal';
import { TokensModal } from './components/TokensModal/TokensModal';
import { CommandPalette } from './components/CommandPalette/CommandPalette';
import { GraphView } from './components/GraphView/GraphView';
import { DatabaseView } from './components/DatabaseView/DatabaseView';
import { SharedNoteView } from './pages/SharedNoteView';

export function App() {
  // Handle public share URLs: /s/:token
  const sharedMatch = window.location.pathname.match(/^\/s\/([^/]+)$/);
  if (sharedMatch) {
    return <SharedNoteView token={decodeURIComponent(sharedMatch[1])} />;
  }

  const [loadingAuth, setLoadingAuth] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [dark, setDark] = useState(true);

  const [tree, setTree] = useState<FolderTreeNode[]>([]);
  const [sharedItems, setSharedItems] = useState<SharedItemSummary[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('editor');
  const [activeNote, setActiveNote] = useState<Note | null>(null);

  const [shareOpen, setShareOpen] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const refreshWorkspace = useCallback(async () => {
    const [treeRes, sharedRes, tagsRes] = await Promise.all([
      api.getTree(),
      api.sharedWithMe(),
      api.listTags(),
    ]);
    setTree(treeRes.tree);
    setSharedItems(sharedRes.items);
    setTags(tagsRes.tags);
  }, []);

  const openNote = useCallback(async (path: string) => {
    try {
      const res = await api.readNote(path);
      setActiveNote(res.note);
      setActiveView('editor');
    } catch (err) {
      console.error('Error loading note:', err);
    }
  }, []);

  // Bootstrap authentication state
  useEffect(() => {
    api
      .authStatus()
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setRegistrationOpen(res.registrationOpen);
        setUser(res.user);
      })
      .finally(() => setLoadingAuth(false));
  }, []);

  // Load workspace once authenticated & subscribe to SSE live events (MCP / disk / share updates)
  useEffect(() => {
    if (!user) return;
    void refreshWorkspace().then(() => {
      // Open Bienvenida.md if present and nothing selected
      api.listNotes().then((res) => {
        if (res.notes.length > 0 && !activeNote) {
          void openNote(res.notes[0].path);
        }
      });
    });

    const sse = new EventSource('/api/events', { withCredentials: true });
    const handleEvent = () => {
      void refreshWorkspace();
    };
    sse.addEventListener('note:created', handleEvent);
    sse.addEventListener('note:updated', handleEvent);
    sse.addEventListener('note:deleted', handleEvent);
    sse.addEventListener('tree:changed', handleEvent);
    sse.addEventListener('share:changed', handleEvent);

    return () => {
      sse.close();
    };
  }, [user, refreshWorkspace]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Filter tree by active tag if selected
  const displayedTree = React.useMemo(() => {
    if (!activeTag) return tree;
    const filterNodes = (nodes: FolderTreeNode[]): FolderTreeNode[] =>
      nodes
        .map((n) => {
          if (n.type === 'note') {
            return n.tags?.includes(activeTag) ? n : null;
          }
          const children = filterNodes(n.children ?? []);
          return children.length > 0 ? { ...n, children } : null;
        })
        .filter((n): n is FolderTreeNode => n !== null);
    return filterNodes(tree);
  }, [tree, activeTag]);

  const handleCreateNote = async (folder?: string) => {
    const rawName = window.prompt('Nombre de la nueva nota:', 'Nueva nota');
    if (!rawName?.trim()) return;
    const clean = rawName.trim().replace(/\.md$/i, '');
    const notePath = folder ? `${folder}/${clean}.md` : `${clean}.md`;
    try {
      const res = await api.createNote({
        path: notePath,
        title: clean,
        content: '',
      });
      await refreshWorkspace();
      setActiveNote(res.note);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'No se pudo crear la nota');
    }
  };

  const handleCreateFolder = async () => {
    const folder = window.prompt('Nombre o ruta de la carpeta (ej. Proyectos/2026):');
    if (!folder?.trim()) return;
    try {
      await api.createFolder(folder.trim());
      await refreshWorkspace();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'No se pudo crear la carpeta');
    }
  };

  const handleDeleteNote = async (path: string) => {
    if (!window.confirm(`¿Eliminar la nota "${path}"?`)) return;
    await api.deleteNote(path);
    if (activeNote?.path === path) setActiveNote(null);
    await refreshWorkspace();
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setActiveNote(null);
  };

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-400 text-sm">
        Iniciando LandaNotes...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        needsSetup={needsSetup}
        registrationOpen={registrationOpen}
        onAuthenticated={(u) => {
          setNeedsSetup(false);
          setUser(u);
        }}
      />
    );
  }

  return (
    <div
      className={`flex h-screen overflow-hidden ${
        dark ? 'bg-zinc-950 text-zinc-100' : 'light bg-white text-zinc-900'
      }`}
    >
      <Sidebar
        user={user}
        tree={displayedTree}
        sharedItems={sharedItems}
        tags={tags}
        activePath={activeNote?.path ?? null}
        activeTag={activeTag}
        activeView={activeView}
        dark={dark}
        onSelectView={setActiveView}
        onSelectNote={(p) => void openNote(p)}
        onCreateNote={(f) => void handleCreateNote(f)}
        onCreateFolder={() => void handleCreateFolder()}
        onDeleteNote={(p) => void handleDeleteNote(p)}
        onSelectTag={setActiveTag}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenTokensModal={() => setTokensOpen(true)}
        onToggleTheme={() => setDark((d) => !d)}
        onLogout={() => void handleLogout()}
      />

      {activeView === 'graph' ? (
        <GraphView dark={dark} onSelectNote={(p) => void openNote(p)} />
      ) : activeView === 'table' || activeView === 'kanban' ? (
        <DatabaseView
          mode={activeView}
          dark={dark}
          onModeChange={(m) => setActiveView(m)}
          onSelectNote={(p) => void openNote(p)}
          onCreateNote={() => void handleCreateNote()}
        />
      ) : activeNote ? (
        <NoteEditor
          key={activeNote.path}
          note={activeNote}
          userName={user.name}
          dark={dark}
          onSave={async (payload) => {
            const res = await api.updateNote({
              path: activeNote.path,
              ...payload,
            });
            setActiveNote(res.note);
            void refreshWorkspace();
          }}
          onOpenShare={() => setShareOpen(true)}
          onNavigateNote={(p) => void openNote(p)}
        />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-4">
          <div className="h-14 w-14 rounded-2xl bg-indigo-600/15 border border-indigo-500/25 flex items-center justify-center text-indigo-400">
            <BookOpen className="h-7 w-7" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">Selecciona o crea una nota</h2>
            <p className="text-sm text-zinc-500 mt-1">
              Pulsa <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 text-xs">Ctrl+K</kbd> para buscar o crea tu primera nota.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCreateNote()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium cursor-pointer"
          >
            <FilePlus className="h-4 w-4" /> Nueva nota
          </button>
        </div>
      )}

      {shareOpen && activeNote && (
        <ShareModal
          notePath={activeNote.path}
          noteTitle={activeNote.title}
          onClose={() => setShareOpen(false)}
        />
      )}

      {tokensOpen && <TokensModal onClose={() => setTokensOpen(false)} />}

      {paletteOpen && (
        <CommandPalette
          hasActiveNote={Boolean(activeNote)}
          onClose={() => setPaletteOpen(false)}
          onSelectNote={(p) => void openNote(p)}
          onCreateNote={() => void handleCreateNote()}
          onOpenShare={() => setShareOpen(true)}
          onOpenTokens={() => setTokensOpen(true)}
          onToggleTheme={() => setDark((d) => !d)}
        />
      )}
    </div>
  );
}
