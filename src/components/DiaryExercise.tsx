import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BookMarked,
  Calendar,
  CheckCircle2,
  Loader2,
  LogIn,
  Sparkles,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import type { CefrLevel, DiaryCorrectionResponse, DiaryEntryRecord } from '../types.ts';
import { isSpeechSynthesisSupported, speakEnglish, stopSpeaking } from '../utils/tts.ts';

interface DiaryExerciseProps {
  level: CefrLevel;
  user: User | null;
  authReady: boolean;
  onSignIn: () => Promise<void>;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDatePt(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const dateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dateObj.getTime())) return dateStr;
  return dateObj.toLocaleDateString('pt-PT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  return Date.now();
}

export function DiaryExercise({ level, user, authReady, onSignIn }: DiaryExerciseProps) {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString);
  const [draftText, setDraftText] = useState('');
  const [correction, setCorrection] = useState<DiaryCorrectionResponse | null>(null);

  const [entries, setEntries] = useState<DiaryEntryRecord[]>([]);
  const [isLoadingEntries, setIsLoadingEntries] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDeleteDate, setConfirmDeleteDate] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const ttsAvailable = isSpeechSynthesisSupported();

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setEntries([]);
      return;
    }

    let cancelled = false;
    const loadEntries = async () => {
      setIsLoadingEntries(true);
      const collectionPath = `users/${user.uid}/diaryEntries`;
      try {
        const q = query(
          collection(db, collectionPath),
          where('ownerId', '==', user.uid),
          orderBy('date', 'desc'),
          limit(60)
        );
        const snapshot = await getDocs(q);
        if (cancelled) return;

        const loaded: DiaryEntryRecord[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: String(d.ownerId ?? user.uid),
            date: String(d.date ?? docSnap.id),
            level: (d.level as CefrLevel) ?? 'B1',
            originalText: String(d.originalText ?? ''),
            correctedText: String(d.correctedText ?? ''),
            feedbackPt: String(d.feedbackPt ?? ''),
            highlights: Array.isArray(d.highlights) ? d.highlights.map(String) : [],
            createdAtMs: toMillis(d.createdAt),
            updatedAtMs: toMillis(d.updatedAt),
          };
        });

        setEntries(loaded);

        const matchForSelected = loaded.find((item) => item.date === selectedDate);
        if (matchForSelected) {
          setDraftText(matchForSelected.originalText);
          setCorrection({
            correctedText: matchForSelected.correctedText,
            feedbackPt: matchForSelected.feedbackPt,
            highlights: matchForSelected.highlights,
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, collectionPath);
      } finally {
        if (!cancelled) {
          setIsLoadingEntries(false);
        }
      }
    };

    void loadEntries();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const handleSelectDate = (newDate: string) => {
    stopSpeaking();
    setIsSpeaking(false);
    setSelectedDate(newDate);
    setConfirmDeleteDate(null);
    setErrorMessage(null);
    setSaveSuccessMessage(null);

    const existing = entries.find((entry) => entry.date === newDate);
    if (existing) {
      setDraftText(existing.originalText);
      setCorrection({
        correctedText: existing.correctedText,
        feedbackPt: existing.feedbackPt,
        highlights: existing.highlights,
      });
    } else {
      setDraftText('');
      setCorrection(null);
    }
  };

  const handleSubmitDiary = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draftText.trim();
    if (!trimmed) {
      setErrorMessage('Escreve primeiro algumas frases em inglês no teu diário.');
      return;
    }
    if (trimmed.length > 4000) {
      setErrorMessage('O texto ultrapassa o limite de 4000 caracteres.');
      return;
    }

    stopSpeaking();
    setIsSpeaking(false);
    setIsSubmitting(true);
    setErrorMessage(null);
    setSaveSuccessMessage(null);
    setConfirmDeleteDate(null);

    try {
      const response = await fetch('/api/diary/correct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed, level }),
      });

      const data = (await response.json()) as DiaryCorrectionResponse & { message?: string };
      if (!response.ok) {
        throw new Error(data?.message || 'Não foi possível corrigir o teu texto.');
      }

      const result: DiaryCorrectionResponse = {
        correctedText: data.correctedText.slice(0, 4000),
        feedbackPt: data.feedbackPt.slice(0, 2000),
        highlights: (data.highlights ?? []).slice(0, 15).map((h) => h.slice(0, 500)),
      };
      setCorrection(result);

      if (user && user.emailVerified) {
        const docPath = `users/${user.uid}/diaryEntries/${selectedDate}`;
        const docRef = doc(db, 'users', user.uid, 'diaryEntries', selectedDate);

        let exists = false;
        try {
          const existingSnap = await getDoc(docRef);
          exists = existingSnap.exists();
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, docPath);
        }

        if (exists) {
          try {
            await updateDoc(docRef, {
              level,
              originalText: trimmed,
              correctedText: result.correctedText,
              feedbackPt: result.feedbackPt,
              highlights: result.highlights,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, docPath);
          }
        } else {
          try {
            await setDoc(docRef, {
              ownerId: user.uid,
              date: selectedDate,
              level,
              originalText: trimmed,
              correctedText: result.correctedText,
              feedbackPt: result.feedbackPt,
              highlights: result.highlights,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, docPath);
          }
        }

        const nowMs = Date.now();
        setEntries((prev) => {
          const filtered = prev.filter((item) => item.date !== selectedDate);
          const previousCreated = prev.find((item) => item.date === selectedDate)?.createdAtMs ?? nowMs;
          const updatedRecord: DiaryEntryRecord = {
            id: selectedDate,
            ownerId: user.uid,
            date: selectedDate,
            level,
            originalText: trimmed,
            correctedText: result.correctedText,
            feedbackPt: result.feedbackPt,
            highlights: result.highlights,
            createdAtMs: previousCreated,
            updatedAtMs: nowMs,
          };
          return [updatedRecord, ...filtered].sort((a, b) => b.date.localeCompare(a.date));
        });

        setSaveSuccessMessage(`Entrada de ${formatDatePt(selectedDate)} corrigida e guardada.`);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Ocorreu um erro ao corrigir o diário. Tenta novamente.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteEntry = async (dateToDelete: string) => {
    if (!user) return;
    setIsDeleting(true);
    setErrorMessage(null);
    const docPath = `users/${user.uid}/diaryEntries/${dateToDelete}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'diaryEntries', dateToDelete));
      setEntries((prev) => prev.filter((item) => item.date !== dateToDelete));
      if (selectedDate === dateToDelete) {
        setDraftText('');
        setCorrection(null);
        setSaveSuccessMessage(null);
      }
      setConfirmDeleteDate(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleListenCorrected = () => {
    if (!correction?.correctedText) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    speakEnglish(correction.correctedText, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    });
  };

  const activeSavedEntry = entries.find((e) => e.date === selectedDate) ?? null;

  return (
    <section className="space-y-6" aria-label="Diário em inglês">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
          Diário em Inglês
        </h1>
        <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl">
          Escreve um pequeno texto sobre o teu dia em inglês. A Saylo corrige o texto para o nível{' '}
          <span className="font-semibold text-slate-900 dark:text-slate-100">{level}</span> e guarda
          cada página por data.
        </p>
      </div>

      {/* Sign-in Prompt Banner if unauthenticated */}
      {authReady && !user && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30">
          <div className="text-sm text-slate-700 dark:text-slate-200">
            <p className="font-semibold text-slate-900 dark:text-slate-50">
              Guarda o teu diário por data
            </p>
            <p className="mt-0.5 text-slate-600 dark:text-slate-300">
              Podes experimentar corrigir um texto agora, ou entrar com a tua conta Google para
              guardar e consultar entradas anteriores por data.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            <span>Entrar com Google</span>
          </button>
        </div>
      )}

      {/* Main Two-Column Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Editor & Correction */}
        <div className="lg:col-span-8 space-y-6">
          <form
            onSubmit={handleSubmitDiary}
            className="p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5"
          >
            {/* Date Picker Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                <label htmlFor="diary-date" className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Data:
                </label>
                <input
                  id="diary-date"
                  type="date"
                  value={selectedDate}
                  max={getTodayDateString()}
                  onChange={(e) => {
                    if (e.target.value) handleSelectDate(e.target.value);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-sky-600 dark:focus:ring-sky-500"
                />
              </div>

              <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {formatDatePt(selectedDate)}
              </span>
            </div>

            {/* Textarea */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="diary-textarea"
                  className="text-sm font-medium text-slate-800 dark:text-slate-200"
                >
                  O teu texto em inglês
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {draftText.length} / 4000
                </span>
              </div>
              <textarea
                id="diary-textarea"
                rows={7}
                maxLength={4000}
                value={draftText}
                onChange={(e) => {
                  setDraftText(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                  if (saveSuccessMessage) setSaveSuccessMessage(null);
                }}
                placeholder="Today I woke up early and drank a cup of coffee before going to work..."
                disabled={isSubmitting}
                className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600 dark:focus:ring-sky-500 resize-y"
              />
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

            {saveSuccessMessage && (
              <div
                role="status"
                className="flex items-center gap-2.5 p-3.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100 text-sm"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>{saveSuccessMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={isSubmitting || !draftText.trim()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>A corrigir...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>{user ? 'Corrigir e guardar' : 'Corrigir texto'}</span>
                  </>
                )}
              </button>

              {activeSavedEntry && user && (
                <div>
                  {confirmDeleteDate === selectedDate ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        Apagar entrada?
                      </span>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => void handleDeleteEntry(selectedDate)}
                        className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors"
                      >
                        {isDeleting ? 'A apagar...' : 'Confirmar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDate(null)}
                        className="px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteDate(selectedDate)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Apagar esta data</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </form>

          {/* Correction Result */}
          {correction && (
            <div className="p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Versão corrigida</span>
                </div>

                {ttsAvailable && (
                  <button
                    type="button"
                    onClick={handleListenCorrected}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>{isSpeaking ? 'Parar áudio' : 'Ouvir texto corrigido'}</span>
                  </button>
                )}
              </div>

              <p className="text-base sm:text-lg leading-relaxed text-slate-900 dark:text-slate-50 whitespace-pre-line">
                {correction.correctedText}
              </p>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Feedback do tutor
                </h2>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {correction.feedbackPt}
                </p>

                {correction.highlights.length > 0 && (
                  <ul className="space-y-2 pt-1">
                    {correction.highlights.map((item, idx) => (
                      <li
                        key={`${idx}-${item.slice(0, 16)}`}
                        className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 leading-relaxed"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Saved Diary Entries by Date */}
        <aside className="lg:col-span-4 p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Páginas guardadas
              </h2>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {entries.length}
            </span>
          </div>

          {!user ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Entra com a tua conta Google para veres o histórico das tuas entradas organizadas por
              data.
            </p>
          ) : isLoadingEntries ? (
            <div className="py-6 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>A carregar diário...</span>
            </div>
          ) : entries.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Ainda não tens páginas guardadas. Escreve o teu primeiro texto e carrega em «Corrigir
              e guardar».
            </p>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {entries.map((entry) => {
                const isActive = entry.date === selectedDate;
                return (
                  <button
                    key={entry.date}
                    type="button"
                    onClick={() => handleSelectDate(entry.date)}
                    className={`w-full text-left p-3.5 rounded-lg border transition-colors ${
                      isActive
                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        {entry.date}
                      </span>
                      <span>Nível {entry.level}</span>
                    </div>
                    <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300 line-clamp-2">
                      {entry.correctedText}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
