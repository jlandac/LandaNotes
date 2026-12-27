import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Plus, Trash2, X } from 'lucide-react';
import { api, type ApiTokenInfo } from '../../api/client';

interface TokensModalProps {
  onClose: () => void;
}

export const TokensModal: React.FC<TokensModalProps> = ({ onClose }) => {
  const [tokens, setTokens] = useState<ApiTokenInfo[]>([]);
  const [name, setName] = useState('Antigravity / Claude MCP');
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    const res = await api.listTokens();
    setTokens(res.tokens);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.createToken(name);
    setNewToken(res.token);
    await load();
  };

  const handleDelete = async (id: string) => {
    await api.deleteToken(id);
    await load();
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        landanotes: {
          command: 'node',
          args: ['/home/juan/Documentos/Proyectos/LandaNotes/apps/mcp/dist/index.js'],
          env: {
            LANDA_VAULT_PATH: '/home/juan/Documentos/Proyectos/LandaNotes/vault',
            ...(newToken ? { LANDA_API_TOKEN: newToken } : {}),
          },
        },
      },
    },
    null,
    2
  );

  const copySnippet = async () => {
    await navigator.clipboard.writeText(mcpSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-indigo-400" />
            <h2 className="font-semibold text-base">Conectar Agentes de IA (MCP)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          <form onSubmit={handleCreate} className="flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre del token (ej. Antigravity)"
              className="flex-1 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Generar token
            </button>
          </form>

          {newToken && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-emerald-300">
                Token creado (cópialo ahora, no volverá a mostrarse completo):
              </div>
              <code className="block p-2 rounded-lg bg-zinc-950 text-emerald-200 break-all select-all">
                {newToken}
              </code>
            </div>
          )}

          {tokens.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Tokens activos
              </div>
              {tokens.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950/60 border border-zinc-800 text-xs"
                >
                  <div>
                    <div className="font-medium text-zinc-200">{t.name}</div>
                    <div className="font-mono text-zinc-500">{t.prefix}••••••••</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(t.id)}
                    className="p-1.5 rounded-lg hover:bg-red-500/15 text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 pt-3 border-t border-zinc-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Configuración MCP lista para copiar
              </span>
              <button
                type="button"
                onClick={() => void copySnippet()}
                className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copiado' : 'Copiar JSON'}
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-zinc-300 overflow-x-auto">
              {mcpSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
