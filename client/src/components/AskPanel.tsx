import { useRef, useState, type FormEvent } from 'react';
import {
  Mic,
  MicOff,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { AskResponse } from '../types';

interface AskPanelProps {
  matchId: string;
}

interface QaItem {
  id: string;
  question: string;
  response: AskResponse;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Best bowler so far?',
  'How many sixes and fours?',
  'What is the current score and run rate?',
  'What is the weather at the stadium?',
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function AskPanel({ matchId }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const speak = (text: string) => {
    if (!voiceEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  };

  const ask = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setError(null);
    setLoading(true);
    try {
      const response = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [
        { id: `${Date.now()}-${Math.random()}`, question: trimmed, response },
        ...prev,
      ]);
      setQuestion('');
      speak(response.answer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach match analyst.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  // Bonus: Voice "Ask the match" via Web Speech API
  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setQuestion(transcript);
          void ask(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      setError(null);
      rec.start();
    } catch {
      setListening(false);
      setError('Could not start microphone.');
    }
  };

  return (
    <section
      aria-label="Ask the match AI analyst"
      className="glass-card flex h-[540px] flex-col overflow-hidden rounded-2xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Ask the Match</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            aria-label={voiceEnabled ? 'Disable spoken answers' : 'Read answers aloud'}
            aria-pressed={voiceEnabled}
            title={voiceEnabled ? 'Spoken answers ON' : 'Read answers aloud'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border text-xs transition ${
              voiceEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
            }`}
          >
            {voiceEnabled ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300 ring-1 ring-sky-500/25">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Zero Hallucination
          </span>
        </div>
      </div>

      {/* Suggested quick prompts */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-slate-800/60 px-3 py-2 slim-scroll">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => void ask(s)}
            className="shrink-0 rounded-full border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-200 disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Answers Stream */}
      <div className="slim-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {history.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/10 ring-1 ring-emerald-500/30">
              <Sparkles className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            </div>
            <p className="mt-3 text-xs font-semibold text-slate-200">
              Ask anything about the stored live data
            </p>
            <p className="mt-1 max-w-xs text-[11px] text-slate-500">
              Every answer is strictly grounded in recorded deliveries — try clicking the weather chip above to see our refusal guardrail in action!
            </p>
          </div>
        ) : (
          history.map((item) => (
            <article key={item.id} className="space-y-1.5 animate-slide-in">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-tr-sm bg-slate-800 px-3 py-2 text-xs text-slate-100">
                  {item.question}
                </p>
              </div>
              <div
                className={`rounded-2xl rounded-tl-sm border p-3 text-xs leading-relaxed ${
                  item.response.refused
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-100'
                    : 'border-emerald-500/25 bg-emerald-500/[0.08] text-slate-100'
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                  {item.response.refused ? (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                      Refused · Out of stored data
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Verified from match data
                    </span>
                  )}
                  <span className="font-mono text-slate-400">
                    ({item.response.sources.join(', ')})
                  </span>
                </div>
                <p>{item.response.answer}</p>
              </div>
            </article>
          ))
        )}
      </div>

      {error && (
        <div role="alert" className="mx-3 mb-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
          {error}
        </div>
      )}

      {/* Input + Voice mic */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-800/80 bg-slate-950/60 p-3"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleListening}
            aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
            aria-pressed={listening}
            title="Voice Ask the Match"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
              listening
                ? 'border-red-500 bg-red-500/20 text-red-300 animate-pulse'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300'
            }`}
          >
            {listening ? (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <label htmlFor="ask-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-input"
            type="text"
            maxLength={400}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={listening ? 'Listening…' : 'Ask: Who is the top scorer?'}
            className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />

          <button
            type="submit"
            disabled={loading || !question.trim()}
            aria-label="Submit question"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300 disabled:opacity-40"
          >
            {loading ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-950 border-t-transparent" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
