import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, MessageSquare, Send, Shield, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../api';
import type { ChatMessage, User } from '../types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  onMessageSent: (message: ChatMessage) => void;
  onOpenAuth: () => void;
}

export function ChatPanel({
  matchId,
  messages,
  user,
  onMessageSent,
  onOpenAuth,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ kind: 'rate' | 'mod' | 'err'; text: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      const res = await api.sendChat(matchId, trimmed);
      onMessageSent(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError({ kind: 'rate', text: err.message });
        } else if (err.status === 422) {
          setError({ kind: 'mod', text: `Blocked by AI moderation: ${err.message}` });
        } else {
          setError({ kind: 'err', text: err.message });
        }
      } else {
        setError({ kind: 'err', text: 'Unable to send message right now.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live fan chat"
      className="glass-card flex h-[540px] flex-col overflow-hidden rounded-2xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Fan Chat</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/25">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          AI Moderated · 5/10s
        </span>
      </div>

      {/* Message List */}
      <div className="slim-scroll flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <MessageSquare className="h-8 w-8 text-slate-700" aria-hidden="true" />
            <p className="mt-2 text-xs font-medium text-slate-300">
              Quiet in the stands!
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Start the conversation — respectful banter only.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = user?.id === msg.userId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="mb-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                  <span className={isMine ? 'font-semibold text-emerald-400' : 'font-semibold text-slate-300'}>
                    {msg.userName}
                  </span>
                  {msg.userRole === 'admin' && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 font-bold uppercase text-amber-300">
                      <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                      mod
                    </span>
                  )}
                  <time dateTime={msg.createdAt}>
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <div
                  className={`max-w-[85%] break-words rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                    isMine
                      ? 'rounded-tr-sm bg-emerald-500/20 text-emerald-50 ring-1 ring-emerald-500/30'
                      : 'rounded-tl-sm bg-slate-800/90 text-slate-100 ring-1 ring-slate-700/70'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Inline error (422 moderation / 429 rate limit) */}
      {error && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${
            error.kind === 'mod'
              ? 'border-red-500/40 bg-red-500/15 text-red-200'
              : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error.text}</span>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-800/80 bg-slate-950/60 p-3"
      >
        {user ? (
          <div className="flex items-center gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="chat-input"
              type="text"
              maxLength={280}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Cheer your team…"
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send message"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300 disabled:opacity-40"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20"
          >
            Sign in to join the live chat
          </button>
        )}
      </form>
    </section>
  );
}
