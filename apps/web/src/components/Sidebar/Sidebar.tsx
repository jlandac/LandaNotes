import React, { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  GitFork,
  Hash,
  Kanban,
  KeyRound,
  LogOut,
  Moon,
  Search,
  Sun,
  Table2,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  FolderTreeNode,
  SharedItemSummary,
  TagCount,
  User,
} from '../../api/client';

export type WorkspaceView = 'editor' | 'table' | 'kanban' | 'graph';

interface SidebarProps {
  user: User;
  tree: FolderTreeNode[];
  sharedItems: SharedItemSummary[];
  tags: TagCount[];
  activePath: string | null;
  activeTag: string | null;
  activeView: WorkspaceView;
  dark: boolean;
  onSelectView: (view: WorkspaceView) => void;
  onSelectNote: (path: string) => void;
  onCreateNote: (folder?: string) => void;
  onCreateFolder: () => void;
  onDeleteNote: (path: string) => void;
  onSelectTag: (tag: string | null) => void;
  onOpenCommandPalette: () => void;
  onOpenTokensModal: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  tree,
  sharedItems,
  tags,
  activePath,
  activeTag,
  activeView,
  dark,
  onSelectView,
  onSelectNote,
  onCreateNote,
  onCreateFolder,
  onDeleteNote,
  onSelectTag,
  onOpenCommandPalette,
  onOpenTokensModal,
  onToggleTheme,
  onLogout,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggleFolder = (path: string) => {
    setExpanded((prev) => ({ ...prev, [path]: !(prev[path] ?? true) }));
  };

  const renderNodes = (nodes: FolderTreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.type === 'folder') {
        const isOpen = expanded[node.path] ?? true;
        return (
          <div key={node.path}>
            <div
              className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-sm cursor-pointer transition ${
                dark ? 'hover:bg-zinc-800/70 text-zinc-300' : 'hover:bg-zinc-200/70 text-zinc-700'
              }`}
              style={{ paddingLeft: `${depth * 14 + 8}px` }}
              onClick={() => toggleFolder(node.path)}
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
              )}
              <Folder className="h-4 w-4 text-amber-400/80 shrink-0" />
              <span className="truncate flex-1 font-medium">{node.name}</span>
              <button
                type="button"
                title="Nueva nota en esta carpeta"
                onClick={(e) => {
                  e.stopPropagation();
                  onCreateNote(node.path);
                }}
                className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-indigo-500/20 text-zinc-400 hover:text-indigo-400"
              >
                <FilePlus className="h-3.5 w-3.5" />
              </button>
            </div>
            {isOpen && node.children && renderNodes(node.children, depth + 1)}
          </div>
        );
      }

      const isActive = activePath === node.path;
      return (
        <div
          key={node.path}
          onClick={() => onSelectNote(node.path)}
          style={{ paddingLeft: `${depth * 14 + 16}px` }}
          className={`group flex items-center gap-2 pr-2 py-1.5 rounded-lg text-sm cursor-pointer transition ${
            isActive
              ? 'bg-indigo-600/20 text-indigo-400 font-medium'
              : dark
                ? 'hover:bg-zinc-800/70 text-zinc-300'
                : 'hover:bg-zinc-200/70 text-zinc-700'
          }`}
        >
          <FileText className="h-3.5 w-3.5 shrink-0 opacity-70" />
          <span className="truncate flex-1">{node.title ?? node.name}</span>
          {node.access === 'owner' && (
            <button
              type="button"
              title="Eliminar nota"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteNote(node.path);
              }}
              className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-red-500/20 text-zinc-500 hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      );
    });

  return (
    <aside
      className={`w-68 shrink-0 flex flex-col border-r h-screen select-none ${
        dark
          ? 'bg-zinc-900/70 border-zinc-800 text-zinc-200'
          : 'bg-zinc-50 border-zinc-200 text-zinc-800'
      }`}
    >
      {/* Header */}
      <div className="p-3 border-b border-inherit flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <BookOpen className="h-4 w-4" />
          </div>
          <span className="font-bold text-sm tracking-tight">LandaNotes</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Nueva nota"
            onClick={() => onCreateNote()}
            className="p-1.5 rounded-lg hover:bg-indigo-500/15 text-zinc-400 hover:text-indigo-400 transition cursor-pointer"
          >
            <FilePlus className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Nueva carpeta"
            onClick={onCreateFolder}
            className="p-1.5 rounded-lg hover:bg-indigo-500/15 text-zinc-400 hover:text-indigo-400 transition cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick Search Trigger + View Switcher */}
      <div className="p-2.5 space-y-2">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs border transition cursor-pointer ${
            dark
              ? 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700'
              : 'bg-white border-zinc-200 text-zinc-500 hover:border-zinc-300'
          }`}
        >
          <Search className="h-3.5 w-3.5" />
          <span className="flex-1 text-left">Buscar notas...</span>
          <kbd className="px-1.5 py-0.5 rounded bg-zinc-800/60 text-[10px] font-mono text-zinc-400">
            Ctrl+K
          </kbd>
        </button>

        <div className="grid grid-cols-3 gap-1 text-[11px]">
          <button
            type="button"
            onClick={() => onSelectView('table')}
            className={`flex items-center justify-center gap-1 py-1.5 rounded-lg transition cursor-pointer ${
              activeView === 'table'
                ? 'bg-indigo-600/20 text-indigo-400 font-medium'
                : dark
                  ? 'bg-zinc-950/50 text-zinc-400 hover:text-zinc-200'
                  : 'bg-zinc-200/60 text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <Table2 className="h-3 w-3" /> Tabla
          </button>
          <button
            type="button"
            onClick={() => onSelectView('kanban')}
            className={`flex items-center justify-center gap-1 py-1.5 rounded-lg transition cursor-pointer ${
              activeView === 'kanban'
                ? 'bg-indigo-600/20 text-indigo-400 font-medium'
                : dark
                  ? 'bg-zinc-950/50 text-zinc-400 hover:text-zinc-200'
                  : 'bg-zinc-200/60 text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <Kanban className="h-3 w-3" /> Kanban
          </button>
          <button
            type="button"
            onClick={() => onSelectView('graph')}
            className={`flex items-center justify-center gap-1 py-1.5 rounded-lg transition cursor-pointer ${
              activeView === 'graph'
                ? 'bg-indigo-600/20 text-indigo-400 font-medium'
                : dark
                  ? 'bg-zinc-950/50 text-zinc-400 hover:text-zinc-200'
                  : 'bg-zinc-200/60 text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <GitFork className="h-3 w-3" /> Grafo
          </button>
        </div>
      </div>

      {/* Scrollable Nav */}
      <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-5">
        {/* Vault Tree */}
        <div>
          <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Espacio de notas
          </div>
          {tree.length === 0 ? (
            <p className="px-2 text-xs text-zinc-500">Sin notas todavía</p>
          ) : (
            renderNodes(tree)
          )}
        </div>

        {/* Shared With Me */}
        {sharedItems.length > 0 && (
          <div>
            <div className="px-2 mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              <Users className="h-3 w-3" />
              Compartidas conmigo
            </div>
            <div className="space-y-0.5">
              {sharedItems.map((item) => (
                <button
                  key={`${item.resourceType}:${item.resourcePath}`}
                  type="button"
                  onClick={() => {
                    if (item.resourceType === 'note') onSelectNote(item.resourcePath);
                  }}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-left transition cursor-pointer ${
                    activePath === item.resourcePath
                      ? 'bg-indigo-600/20 text-indigo-400 font-medium'
                      : dark
                        ? 'hover:bg-zinc-800/70 text-zinc-300'
                        : 'hover:bg-zinc-200/70 text-zinc-700'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span className="truncate flex-1">{item.title}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-400">
                    {item.role === 'editor' ? 'Editor' : 'Lector'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <div>
            <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              <span>Etiquetas</span>
              {activeTag && (
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className="text-[10px] text-indigo-400 hover:underline normal-case cursor-pointer"
                >
                  Limpiar
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 px-2">
              {tags.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => onSelectTag(activeTag === t.tag ? null : t.tag)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs transition cursor-pointer ${
                    activeTag === t.tag
                      ? 'bg-indigo-600 text-white'
                      : dark
                        ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300'
                  }`}
                >
                  <Hash className="h-2.5 w-2.5 opacity-70" />
                  {t.tag}
                  <span className="opacity-60 text-[10px]">{t.count}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer / User & MCP Tokens */}
      <div className="p-2.5 border-t border-inherit space-y-2">
        <button
          type="button"
          onClick={onOpenTokensModal}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
            dark
              ? 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-500/20'
              : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span>Agentes IA / Tokens MCP</span>
        </button>

        <div className="flex items-center justify-between px-1">
          <div className="min-w-0">
            <div className="text-xs font-semibold truncate">{user.name}</div>
            <div className="text-[11px] text-zinc-500 truncate">{user.email}</div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="Cambiar tema"
              onClick={onToggleTheme}
              className="p-1.5 rounded-lg hover:bg-zinc-800/60 text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              title="Cerrar sesión"
              onClick={onLogout}
              className="p-1.5 rounded-lg hover:bg-red-500/15 text-zinc-400 hover:text-red-400 transition cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
