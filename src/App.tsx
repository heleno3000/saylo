import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  GraduationCap,
  HelpCircle,
  LogIn,
  LogOut,
  Moon,
  NotebookPen,
  Sun,
} from 'lucide-react';
import { DiaryExercise } from './components/DiaryExercise.tsx';
import { DoubtsExercise } from './components/DoubtsExercise.tsx';
import { ReadingExercise } from './components/ReadingExercise.tsx';
import { VerbQuizExercise } from './components/VerbQuizExercise.tsx';
import { auth, googleProvider } from './firebase.ts';
import type { CefrLevel, ExerciseTab, SessionProgress } from './types.ts';

const LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const SESSION_LEVEL_KEY = 'saylo_level';
const SESSION_PROGRESS_KEY = 'saylo_progress';
const THEME_KEY = 'saylo_theme';

function loadSessionLevel(): CefrLevel {
  try {
    const saved = sessionStorage.getItem(SESSION_LEVEL_KEY);
    if (saved && LEVELS.includes(saved as CefrLevel)) {
      return saved as CefrLevel;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'B1';
}

function loadSessionProgress(): SessionProgress {
  try {
    const raw = sessionStorage.getItem(SESSION_PROGRESS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionProgress>;
      return {
        textsRead: typeof parsed.textsRead === 'number' ? parsed.textsRead : 0,
        readingScores: Array.isArray(parsed.readingScores) ? parsed.readingScores : [],
        verbsPractised: Array.isArray(parsed.verbsPractised) ? parsed.verbsPractised : [],
      };
    }
  } catch {
    // Ignore storage access errors
  }
  return { textsRead: 0, readingScores: [], verbsPractised: [] };
}

function loadInitialDarkMode(): boolean {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ExerciseTab>('reading');
  const [level, setLevel] = useState<CefrLevel>(loadSessionLevel);
  const [progress, setProgress] = useState<SessionProgress>(loadSessionProgress);
  const [darkMode, setDarkMode] = useState<boolean>(loadInitialDarkMode);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_LEVEL_KEY, level);
    } catch {
      // Ignore storage access errors
    }
  }, [level]);

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_PROGRESS_KEY, JSON.stringify(progress));
    } catch {
      // Ignore storage access errors
    }
  }, [progress]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthError('Não foi possível iniciar sessão com a conta Google. Tenta novamente.');
      }
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    try {
      await signOut(auth);
    } catch {
      setAuthError('Não foi possível terminar sessão. Tenta novamente.');
    }
  };

  const handleReadingCompleted = (score: number) => {
    setProgress((prev) => ({
      ...prev,
      textsRead: prev.textsRead + 1,
      readingScores: [...prev.readingScores, score],
    }));
  };

  const handleVerbCompleted = (verbInfinitive: string) => {
    const cleanVerb = verbInfinitive.trim().toLowerCase();
    if (!cleanVerb) return;

    setProgress((prev) => {
      const alreadyExists = prev.verbsPractised.some(
        (v) => v.toLowerCase() === cleanVerb
      );
      return {
        ...prev,
        verbsPractised: alreadyExists
          ? prev.verbsPractised
          : [...prev.verbsPractised, verbInfinitive.trim()],
      };
    });
  };

  const averageReadingScore =
    progress.readingScores.length > 0
      ? Math.round(
          progress.readingScores.reduce((sum, s) => sum + s, 0) /
            progress.readingScores.length
        )
      : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Brand wordmark */}
          <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0">
            Saylo - Say it your way
          </span>

          {/* Zone 2: Desktop Exercise Switcher */}
          <nav
            aria-label="Exercícios"
            className="hidden md:flex items-center gap-6 h-full"
          >
            <button
              type="button"
              onClick={() => setActiveTab('reading')}
              aria-current={activeTab === 'reading' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 h-full border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'reading'
                  ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              <span>Leitura</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('verbs')}
              aria-current={activeTab === 'verbs' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 h-full border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'verbs'
                  ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
              <span>Verbos</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('diary')}
              aria-current={activeTab === 'diary' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 h-full border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'diary'
                  ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <NotebookPen className="w-4 h-4" aria-hidden="true" />
              <span>Diário</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('doubts')}
              aria-current={activeTab === 'doubts' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 h-full border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'doubts'
                  ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
              <span>Dúvidas</span>
            </button>
          </nav>

          {/* Zone 3: Dark mode toggle */}
          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            aria-pressed={darkMode}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            {darkMode ? (
              <>
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                <span className="hidden sm:inline">Modo claro</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-slate-600" aria-hidden="true" />
                <span className="hidden sm:inline">Modo escuro</span>
              </>
            )}
          </button>
        </div>

        {/* Mobile Exercise Switcher */}
        <nav
          aria-label="Exercícios (móvel)"
          className="md:hidden border-t border-slate-100 dark:border-slate-800 grid grid-cols-4"
        >
          <button
            type="button"
            onClick={() => setActiveTab('reading')}
            aria-current={activeTab === 'reading' ? 'page' : undefined}
            className={`inline-flex items-center justify-center gap-1.5 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'reading'
                ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                : 'border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Leitura</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('verbs')}
            aria-current={activeTab === 'verbs' ? 'page' : undefined}
            className={`inline-flex items-center justify-center gap-1.5 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'verbs'
                ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                : 'border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Verbos</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('diary')}
            aria-current={activeTab === 'diary' ? 'page' : undefined}
            className={`inline-flex items-center justify-center gap-1.5 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'diary'
                ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                : 'border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            <NotebookPen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Diário</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('doubts')}
            aria-current={activeTab === 'doubts' ? 'page' : undefined}
            className={`inline-flex items-center justify-center gap-1.5 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'doubts'
                ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
                : 'border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Dúvidas</span>
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {/* Level Selector, Session Progress & Account Toolbar */}
        <div className="space-y-3 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Level Selector */}
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Nível:
              </span>
              <div
                role="group"
                aria-label="Selecionar nível de inglês"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800"
              >
                {LEVELS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLevel(lvl)}
                    aria-pressed={level === lvl}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                      level === lvl
                        ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* Session Progress & Account Status */}
            <div className="flex flex-wrap items-center justify-between lg:justify-end gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <div
                aria-label="Progresso da sessão"
                className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <span>Textos lidos:</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {progress.textsRead}
                  </span>
                </div>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <div className="flex items-center gap-1.5">
                  <span>Média:</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {averageReadingScore !== null ? `${averageReadingScore}%` : '—'}
                  </span>
                </div>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <div className="flex items-center gap-1.5">
                  <span>Verbos:</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {progress.verbsPractised.length}
                  </span>
                  {progress.verbsPractised.length > 0 && (
                    <span className="text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                      ({progress.verbsPractised.join(', ')})
                    </span>
                  )}
                </div>
              </div>

              {authReady && (
                <div className="flex items-center gap-2">
                  {user ? (
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                    >
                      <span className="truncate max-w-[140px]">
                        {user.displayName || user.email}
                      </span>
                      <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSignIn()}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap"
                    >
                      <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Entrar</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {authError && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {authError}
            </p>
          )}
        </div>

        {/* Active Exercise */}
        {activeTab === 'reading' && (
          <ReadingExercise level={level} onReadingCompleted={handleReadingCompleted} />
        )}
        {activeTab === 'verbs' && (
          <VerbQuizExercise level={level} onVerbCompleted={handleVerbCompleted} />
        )}
        {activeTab === 'diary' && (
          <DiaryExercise
            level={level}
            user={user}
            authReady={authReady}
            onSignIn={handleSignIn}
          />
        )}
        {activeTab === 'doubts' && (
          <DoubtsExercise
            level={level}
            user={user}
            authReady={authReady}
            onSignIn={handleSignIn}
          />
        )}
      </main>
    </div>
  );
}
