import React, { useEffect, useState } from 'react';
import { BookOpen, Lock } from 'lucide-react';
import { api, type Note, type ShareLink } from '../api/client';
import { NoteEditor } from '../components/Editor/NoteEditor';

interface SharedNoteViewProps {
  token: string;
}

export const SharedNoteView: React.FC<SharedNoteViewProps> = ({ token }) => {
  const [note, setNote] = useState<Note | null>(null);
  const [link, setLink] = useState<ShareLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guestName] = useState(() => `Invitado-${Math.floor(100 + Math.random() * 900)}`);

  useEffect(() => {
    api
      .getSharedByToken(token)
      .then((res) => {
        setLink(res.link);
        if (res.note) setNote(res.note);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Enlace inválido o caducado');
      });
  }, [token]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-100 p-6">
        <div className="max-w-md text-center space-y-3">
          <Lock className="h-10 w-10 text-zinc-500 mx-auto" />
          <h1 className="text-xl font-bold">Enlace no disponible</h1>
          <p className="text-sm text-zinc-400">{error}</p>
        </div>
      </div>
    );
  }

  if (!note || !link) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-400 text-sm">
        Cargando nota compartida...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      <div className="h-10 px-4 bg-indigo-600/15 border-b border-indigo-500/25 flex items-center justify-between text-xs text-indigo-200">
        <div className="flex items-center gap-2">
          <BookOpen className="h-3.5 w-3.5 text-indigo-400" />
          <span>Nota compartida desde LandaNotes</span>
        </div>
        <span>
          {link.access === 'editor' ? 'Edición colaborativa habilitada' : 'Modo solo lectura'}
        </span>
      </div>
      <NoteEditor
        note={{ ...note, access: link.access }}
        userName={guestName}
        shareToken={token}
        dark={true}
        onSave={async (payload) => {
          const res = await api.updateSharedByToken(token, {
            path: note.path,
            ...payload,
          });
          setNote(res.note);
        }}
      />
    </div>
  );
};
