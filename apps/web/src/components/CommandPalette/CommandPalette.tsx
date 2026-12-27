import React, { useEffect, useRef, useState } from 'react';
import { FilePlus, FileText, KeyRound, Moon, Search, Share2, Sparkles } from 'lucide-react';
import { api, type SearchResult, type SemanticSearchResult } from '../../api/client';

interface CommandPaletteProps {
  hasActiveNote: boolean;
  onClose: () => void;
  onSelectNote: (path: string) => void;
  onCreateNote: () => void;
  onOpenShare: () => void;
  onOpenTokens: () => void;
  onToggleTheme: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  hasActiveNote,
  onClose,
  onSelectNote,
  onCreateNote,
  onOpenShare,
  onOpenTokens,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'fts' | 'semantic'>('fts');
  const [results, setResults] = useState<Array<SearchResult | SemanticSearchResult>>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        if (searchMode === 'semantic' && query.trim()) {
          const res = await api.semanticSearch(query);
          if (active) {
            setResults(res.results);
            setSelectedIndex(0);
          }
        } else {
          const res = await api.search(query);
          if (active) {
            setResults(res.results);
            setSelectedIndex(0);
          }
        }
      } catch {
        // ignore
      }
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, searchMode]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[selectedIndex]) {
      e.preventDefault();
      onSelectNote(results[selectedIndex].path);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800">
          {searchMode === 'semantic' ? (
            <Sparkles className="h-4 w-4 text-indigo-400 shrink-0" />
          ) : (
            <Search className="h-4 w-4 text-zinc-400 shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              searchMode === 'semantic'
                ? 'Buscar por significado o concepto (RAG)...'
                : 'Buscar notas por título, contenido o etiqueta...'
            }
            className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-zinc-500"
          />
          <div className="flex items-center p-0.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px]">
            <button
              type="button"
              onClick={() => setSearchMode('fts')}
              className={`px-2 py-0.5 rounded-md cursor-pointer ${
                searchMode === 'fts' ? 'bg-zinc-800 text-white' : 'text-zinc-500'
              }`}
            >
              Texto
            </button>
            <button
              type="button"
              onClick={() => setSearchMode('semantic')}
              className={`px-2 py-0.5 rounded-md cursor-pointer ${
                searchMode === 'semantic' ? 'bg-indigo-600 text-white' : 'text-zinc-500'
              }`}
            >
              Semántica
            </button>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {results.length > 0 ? (
            results.map((item, idx) => (
              <button
                key={item.path}
                type="button"
                onClick={() => {
                  onSelectNote(item.path);
                  onClose();
                }}
                className={`w-full text-left px-3 py-2.5 rounded-xl flex items-start gap-3 transition cursor-pointer ${
                  idx === selectedIndex ? 'bg-indigo-600/20 text-indigo-200' : 'hover:bg-zinc-800/70'
                }`}
              >
                <FileText className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm truncate">{item.title}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {'score' in item && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-mono">
                          {Math.round(item.score * 100)}%
                        </span>
                      )}
                      <span className="text-[11px] text-zinc-500 truncate max-w-36">{item.path}</span>
                    </div>
                  </div>
                  {'snippet' in item && item.snippet ? (
                    <div
                      className="text-xs text-zinc-400 line-clamp-1 mt-0.5 [&_mark]:bg-indigo-500/30 [&_mark]:text-indigo-200 [&_mark]:rounded [&_mark]:px-0.5"
                      dangerouslySetInnerHTML={{ __html: item.snippet }}
                    />
                  ) : 'excerpt' in item && item.excerpt ? (
                    <div className="text-xs text-zinc-400 line-clamp-1 mt-0.5">{item.excerpt}</div>
                  ) : null}
                </div>
              </button>
            ))
          ) : (
            <div className="px-3 py-6 text-center text-xs text-zinc-500">
              No se encontraron notas para «{query}»
            </div>
          )}
        </div>

        <div className="px-3 py-2.5 border-t border-zinc-800 bg-zinc-950/60 flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              onCreateNote();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
          >
            <FilePlus className="h-3.5 w-3.5" /> Nueva nota
          </button>
          {hasActiveNote && (
            <button
              type="button"
              onClick={() => {
                onOpenShare();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" /> Compartir nota actual
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onOpenTokens();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" /> Tokens MCP
          </button>
          <button
            type="button"
            onClick={() => {
              onToggleTheme();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
          >
            <Moon className="h-3.5 w-3.5" /> Cambiar tema
          </button>
        </div>
      </div>
    </div>
  );
};
