import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  HelpCircle,
  Loader2,
  LogIn,
  Send,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import type { CefrLevel, DoubtAnswerResponse, DoubtEntryRecord } from '../types.ts';
import { isSpeechSynthesisSupported, speakEnglish } from '../utils/tts.ts';

interface DoubtsExerciseProps {
  level: CefrLevel;
  user: User | null;
  authReady: boolean;
  onSignIn: () => Promise<void>;
}

const EXAMPLE_DOUBTS = [
  "Qual é a diferença entre 'make' e 'do'?",
  "Quando devo usar 'for' e 'since'?",
  "Como se usa o Present Perfect em inglês?",
  "Qual é a diferença entre 'used to' e 'usually'?",
];

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  return Date.now();
}

function formatTimestampPt(ms: number): string {
  return new Date(ms).toLocaleDateString('pt-PT', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DoubtsExercise({ level, user, authReady, onSignIn }: DoubtsExerciseProps) {
  const [questionInput, setQuestionInput] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [doubts, setDoubts] = useState<DoubtEntryRecord[]>([]);

  const ttsAvailable = isSpeechSynthesisSupported();

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setDoubts([]);
      return;
    }

    let cancelled = false;
    const loadDoubts = async () => {
      setIsLoadingHistory(true);
      const collectionPath = `users/${user.uid}/doubts`;
      try {
        const q = query(
          collection(db, collectionPath),
          where('ownerId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(40)
        );
        const snapshot = await getDocs(q);
        if (cancelled) return;

        const loaded: DoubtEntryRecord[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: String(d.ownerId ?? user.uid),
            level: (d.level as CefrLevel) ?? 'B1',
            question: String(d.question ?? ''),
            answerPt: String(d.answerPt ?? ''),
            examples: Array.isArray(d.examples) ? d.examples.map(String) : [],
            createdAtMs: toMillis(d.createdAt),
          };
        });
        setDoubts(loaded);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, collectionPath);
      } finally {
        if (!cancelled) setIsLoadingHistory(false);
      }
    };

    void loadDoubts();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const askDoubt = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed) {
      setErrorMessage('Escreve a tua dúvida antes de enviar.');
      return;
    }
    if (trimmed.length > 1500) {
      setErrorMessage('A dúvida ultrapassa o limite de 1500 caracteres.');
      return;
    }

    setIsAsking(true);
    setErrorMessage(null);

    try {
      const response = await fetch('/api/doubts/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed, level }),
      });

      const data = (await response.json()) as DoubtAnswerResponse & { message?: string };
      if (!response.ok) {
        throw new Error(data?.message || 'Não foi possível responder à tua dúvida.');
      }

      const answerPt = data.answerPt.slice(0, 4000);
      const examples = (data.examples ?? []).slice(0, 6).map((ex) => ex.slice(0, 400));

      let savedId = `local-${Date.now()}`;
      if (user && user.emailVerified) {
        const collectionPath = `users/${user.uid}/doubts`;
        try {
          const docRef = await addDoc(collection(db, collectionPath), {
            ownerId: user.uid,
            level,
            question: trimmed,
            answerPt,
            examples,
            createdAt: serverTimestamp(),
          });
          savedId = docRef.id;
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, collectionPath);
        }
      }

      const newRecord: DoubtEntryRecord = {
        id: savedId,
        ownerId: user?.uid ?? 'local',
        level,
        question: trimmed,
        answerPt,
        examples,
        createdAtMs: Date.now(),
      };

      setDoubts((prev) => [newRecord, ...prev]);
      setQuestionInput('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Ocorreu um erro ao obter resposta. Tenta novamente.'
      );
    } finally {
      setIsAsking(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askDoubt(questionInput);
  };

  const handleDeleteDoubt = async (doubtId: string) => {
    if (!user || doubtId.startsWith('local-')) {
      setDoubts((prev) => prev.filter((item) => item.id !== doubtId));
      return;
    }

    const docPath = `users/${user.uid}/doubts/${doubtId}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'doubts', doubtId));
      setDoubts((prev) => prev.filter((item) => item.id !== doubtId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
  };

  return (
    <section className="space-y-6" aria-label="Dúvidas de inglês">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
          Dúvidas de Inglês
        </h1>
        <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl">
          Escreve qualquer dúvida sobre gramática, vocabulário ou expressões e recebe uma explicação
          clara em português europeu para o nível{' '}
          <span className="font-semibold text-slate-900 dark:text-slate-100">{level}</span>.
        </p>
      </div>

      {/* Optional sign-in note */}
      {authReady && !user && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Podes tirar dúvidas imediatamente. Se quiseres guardar o teu histórico de dúvidas, entra
            com a tua conta Google.
          </p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            <span>Entrar com Google</span>
          </button>
        </div>
      )}

      {/* Ask Form */}
      <form
        onSubmit={handleSubmit}
        className="p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="doubt-input"
              className="text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              A tua dúvida
            </label>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {questionInput.length} / 1500
            </span>
          </div>
          <textarea
            id="doubt-input"
            rows={3}
            maxLength={1500}
            value={questionInput}
            onChange={(e) => {
              setQuestionInput(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="Escreve aqui a tua dúvida... (ex.: Quando uso 'in', 'on' e 'at' para horas e lugares?)"
            disabled={isAsking}
            className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600 dark:focus:ring-sky-500 resize-y"
          />
        </div>

        {/* Quick suggestions */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          <span>Exemplos:</span>
          {EXAMPLE_DOUBTS.map((item, idx) => (
            <span key={item} className="inline-flex items-center gap-2.5">
              <button
                type="button"
                disabled={isAsking}
                onClick={() => setQuestionInput(item)}
                className="text-left font-medium text-sky-700 dark:text-sky-400 hover:underline"
              >
                {item}
              </button>
              {idx < EXAMPLE_DOUBTS.length - 1 && <span aria-hidden="true">·</span>}
            </span>
          ))}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100 text-sm"
          >
            <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={isAsking || !questionInput.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            {isAsking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>A responder...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Enviar dúvida</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Doubts Answers List */}
      {isLoadingHistory ? (
        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="w-5 h-5 animate-spin text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>A carregar as tuas dúvidas anteriores...</span>
        </div>
      ) : doubts.length === 0 ? (
        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-2">
          <HelpCircle className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Tens alguma pergunta sobre inglês?
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Escreve acima qualquer questão sobre tempos verbais, preposições, vocabulário ou
            traduções.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {doubts.map((item) => (
            <article
              key={item.id}
              className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
            >
              <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Nível {item.level}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatTimestampPt(item.createdAtMs)}</span>
                  </div>
                  <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-50">
                    {item.question}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => void handleDeleteDoubt(item.id)}
                  aria-label="Apagar dúvida"
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                {item.answerPt}
              </p>

              {item.examples.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Exemplos práticos
                  </div>
                  <ul className="space-y-2">
                    {item.examples.map((ex, idx) => {
                      const englishPart = ex.split('—')[0]?.split(' - ')[0]?.trim() || ex;
                      return (
                        <li
                          key={`${item.id}-ex-${idx}`}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm text-slate-800 dark:text-slate-200"
                        >
                          <span>{ex}</span>
                          {ttsAvailable && (
                            <button
                              type="button"
                              onClick={() => speakEnglish(englishPart)}
                              aria-label={`Ouvir exemplo: ${englishPart}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Ouvir</span>
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
