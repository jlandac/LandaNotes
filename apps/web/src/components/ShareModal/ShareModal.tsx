import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, Trash2, UserPlus, X } from 'lucide-react';
import {
  api,
  type AccessRole,
  type PermissionEntry,
  type ShareAccess,
  type ShareLink,
  type User,
} from '../../api/client';

interface ShareModalProps {
  notePath: string;
  noteTitle: string;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ notePath, noteTitle, onClose }) => {
  const [permissions, setPermissions] = useState<PermissionEntry[]>([]);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AccessRole>('editor');
  const [linkAccess, setLinkAccess] = useState<ShareAccess>('viewer');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [sharesRes, usersRes] = await Promise.all([
        api.listShares('note', notePath),
        api.listUsers(),
      ]);
      setPermissions(sharesRes.permissions);
      setLinks(sharesRes.links);
      setUsers(usersRes.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los permisos');
    }
  };

  useEffect(() => {
    void load();
  }, [notePath]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim()) return;
    try {
      await api.grantPermission({
        resourceType: 'note',
        resourcePath: notePath,
        email: email.trim(),
        role,
      });
      setEmail('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al compartir');
    }
  };

  const handleRevokeUser = async (userId: string) => {
    await api.revokePermission('note', notePath, userId);
    await load();
  };

  const handleCreateLink = async () => {
    setError(null);
    try {
      await api.createShareLink({
        resourceType: 'note',
        resourcePath: notePath,
        access: linkAccess,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear enlace');
    }
  };

  const handleRevokeLink = async (id: string) => {
    await api.revokeShareLink(id);
    await load();
  };

  const copyLink = async (link: ShareLink) => {
    const url = `${window.location.origin}/s/${link.token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div>
            <h2 className="font-semibold text-base">Compartir nota</h2>
            <p className="text-xs text-zinc-400 truncate max-w-sm">{noteTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-6 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* Share with registered user */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <UserPlus className="h-3.5 w-3.5" />
              Invitar usuarios registrados
            </h3>
            <form onSubmit={handleInvite} className="flex gap-2">
              <input
                type="email"
                list="landa-users-list"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@ejemplo.com"
                className="flex-1 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm focus:outline-none focus:border-indigo-500"
              />
              <datalist id="landa-users-list">
                {users.map((u) => (
                  <option key={u.id} value={u.email}>
                    {u.name}
                  </option>
                ))}
              </datalist>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as AccessRole)}
                className="px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm"
              >
                <option value="viewer">Lector</option>
                <option value="editor">Editor</option>
              </select>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium cursor-pointer"
              >
                Añadir
              </button>
            </form>

            {permissions.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {permissions.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950/60 border border-zinc-800/80 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{p.userName}</div>
                      <div className="text-xs text-zinc-500 truncate">{p.userEmail}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300">
                        {p.role === 'editor' ? 'Editor' : p.role === 'owner' ? 'Propietario' : 'Lector'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRevokeUser(p.userId)}
                        className="p-1 rounded-lg hover:bg-red-500/15 text-zinc-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Share Links */}
          <div className="space-y-3 pt-4 border-t border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5" />
              Enlaces de compartición por URL
            </h3>
            <div className="flex gap-2">
              <select
                value={linkAccess}
                onChange={(e) => setLinkAccess(e.target.value as ShareAccess)}
                className="flex-1 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm"
              >
                <option value="viewer">Cualquiera con el enlace puede leer</option>
                <option value="editor">Cualquiera con el enlace puede editar en tiempo real</option>
              </select>
              <button
                type="button"
                onClick={handleCreateLink}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-medium cursor-pointer"
              >
                Generar enlace
              </button>
            </div>

            {links.length > 0 && (
              <div className="space-y-2">
                {links.map((link) => (
                  <div
                    key={link.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950/60 border border-zinc-800/80 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-zinc-300 truncate">
                        /s/{link.token}
                      </div>
                      <div className="text-zinc-500 mt-0.5">
                        {link.access === 'editor' ? 'Edición colaborativa' : 'Solo lectura'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyLink(link)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600/30 cursor-pointer"
                    >
                      {copiedId === link.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copiar
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRevokeLink(link.id)}
                      className="p-1.5 rounded-lg hover:bg-red-500/15 text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
