import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Search,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  CefrLevel,
  QuizQuestion,
  QuizQuestionType,
  VerbQuizResponse,
  VerbSummary,
} from '../types.ts';
import { isSpeechSynthesisSupported, speakEnglish } from '../utils/tts.ts';

interface VerbQuizExerciseProps {
  level: CefrLevel;
  onVerbCompleted: (verbInfinitive: string) => void;
}

interface AnswerRecord {
  question: QuizQuestion;
  userAnswer: string;
  isCorrect: boolean;
}

const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  multiple_choice: 'Escolha múltipla',
  fill_blank: 'Preencher o espaço',
  translate: 'Tradução (PT → EN)',
  word_order: 'Ordenar palavras',
};

const SUGGESTED_VERBS = ['go', 'make', 'speak', 'take', 'write', 'understand'];

const CONTRACTION_PAIRS: Array<[RegExp, string]> = [
  [/\bi'm\b/g, 'i am'],
  [/\byou're\b/g, 'you are'],
  [/\bhe's\b/g, 'he is'],
  [/\bshe's\b/g, 'she is'],
  [/\bit's\b/g, 'it is'],
  [/\bwe're\b/g, 'we are'],
  [/\bthey're\b/g, 'they are'],
  [/\bi've\b/g, 'i have'],
  [/\byou've\b/g, 'you have'],
  [/\bwe've\b/g, 'we have'],
  [/\bthey've\b/g, 'they have'],
  [/\bi'll\b/g, 'i will'],
  [/\byou'll\b/g, 'you will'],
  [/\bhe'll\b/g, 'he will'],
  [/\bshe'll\b/g, 'she will'],
  [/\bwe'll\b/g, 'we will'],
  [/\bthey'll\b/g, 'they will'],
  [/\bdon't\b/g, 'do not'],
  [/\bdoesn't\b/g, 'does not'],
  [/\bdidn't\b/g, 'did not'],
  [/\bisn't\b/g, 'is not'],
  [/\baren't\b/g, 'are not'],
  [/\bwasn't\b/g, 'was not'],
  [/\bweren't\b/g, 'were not'],
  [/\bhaven't\b/g, 'have not'],
  [/\bhasn't\b/g, 'has not'],
  [/\bhadn't\b/g, 'had not'],
  [/\bwon't\b/g, 'will not'],
  [/\bcan't\b/g, 'cannot'],
  [/\bcouldn't\b/g, 'could not'],
  [/\bwouldn't\b/g, 'would not'],
  [/\bshouldn't\b/g, 'should not'],
];

function normalizeAnswer(value: string): string {
  let normalized = value
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[.,!?;:"“”()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [pattern, replacement] of CONTRACTION_PAIRS) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized.replace(/\s+/g, ' ').trim();
}

function isUserAnswerCorrect(question: QuizQuestion, userAnswer: string): boolean {
  if (!userAnswer.trim()) return false;

  if (question.type === 'multiple_choice') {
    return userAnswer.trim() === question.correctAnswer.trim();
  }

  const normalizedUser = normalizeAnswer(userAnswer);
  const candidates = [question.correctAnswer, ...(question.acceptedAnswers ?? [])];
  return candidates.some((candidate) => normalizeAnswer(candidate) === normalizedUser);
}

export function VerbQuizExercise({ level, onVerbCompleted }: VerbQuizExerciseProps) {
  const [verbInput, setVerbInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [invalidVerbMessage, setInvalidVerbMessage] = useState<string | null>(null);

  const [summary, setSummary] = useState<VerbSummary | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState('');
  const [textAnswer, setTextAnswer] = useState('');
  const [orderedWordIndices, setOrderedWordIndices] = useState<number[]>([]);

  const [currentFeedback, setCurrentFeedback] = useState<AnswerRecord | null>(null);
  const [records, setRecords] = useState<AnswerRecord[]>([]);
  const [isFinished, setIsFinished] = useState(false);

  const ttsAvailable = isSpeechSynthesisSupported();

  const resetQuestionInputState = () => {
    setSelectedOption('');
    setTextAnswer('');
    setOrderedWordIndices([]);
    setCurrentFeedback(null);
  };

  const generateQuizForVerb = async (targetVerb: string) => {
    const trimmed = targetVerb.trim();
    if (!trimmed) {
      setInvalidVerbMessage('Escreve um verbo em inglês antes de criar o quiz.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInvalidVerbMessage(null);

    try {
      const response = await fetch('/api/verb-quiz/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verb: trimmed, level }),
      });

      const data = (await response.json()) as VerbQuizResponse & { message?: string };

      if (!response.ok) {
        throw new Error(data?.message || 'Não foi possível criar o quiz.');
      }

      if (!data.valid || !data.summary || !data.questions?.length) {
        setInvalidVerbMessage(
          data.message ||
            `«${trimmed}» não parece ser um verbo inglês válido. Tenta outro verbo, por exemplo: go, make, study.`
        );
        return;
      }

      setSummary(data.summary);
      setQuestions(data.questions);
      setCurrentIndex(0);
      setRecords([]);
      setIsFinished(false);
      resetQuestionInputState();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Ocorreu um erro ao gerar o quiz. Tenta novamente.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmitVerb = (e: FormEvent) => {
    e.preventDefault();
    void generateQuizForVerb(verbInput);
  };

  const currentQuestion = questions[currentIndex] ?? null;

  const currentUserAnswer = (() => {
    if (!currentQuestion) return '';
    if (currentQuestion.type === 'multiple_choice') return selectedOption;
    if (currentQuestion.type === 'word_order') {
      const bank = currentQuestion.scrambledWords ?? [];
      return orderedWordIndices.map((idx) => bank[idx]).join(' ');
    }
    return textAnswer;
  })();

  const canCheckAnswer = currentUserAnswer.trim().length > 0 && !currentFeedback;

  const handleCheckAnswer = () => {
    if (!currentQuestion || currentFeedback) return;
    const isCorrect = isUserAnswerCorrect(currentQuestion, currentUserAnswer);
    const record: AnswerRecord = {
      question: currentQuestion,
      userAnswer: currentUserAnswer.trim(),
      isCorrect,
    };
    setCurrentFeedback(record);
    setRecords((prev) => [...prev, record]);
  };

  const handleNextQuestion = () => {
    if (currentIndex + 1 >= questions.length) {
      setIsFinished(true);
      if (summary) {
        onVerbCompleted(summary.infinitive);
      }
    } else {
      setCurrentIndex((prev) => prev + 1);
      resetQuestionInputState();
    }
  };

  const handleRepeatQuiz = () => {
    setCurrentIndex(0);
    setRecords([]);
    setIsFinished(false);
    resetQuestionInputState();
  };

  const handleNewVerb = () => {
    setSummary(null);
    setQuestions([]);
    setCurrentIndex(0);
    setRecords([]);
    setIsFinished(false);
    setVerbInput('');
    setInvalidVerbMessage(null);
    setErrorMessage(null);
    resetQuestionInputState();
  };

  const handleToggleWordIndex = (idx: number) => {
    if (currentFeedback) return;
    setOrderedWordIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const correctCount = records.filter((r) => r.isCorrect).length;
  const wrongRecords = records.filter((r) => !r.isCorrect);
  const scorePercent =
    questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;

  return (
    <section className="space-y-6" aria-label="Exercício de quiz de verbos">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
          Quiz de Verbos
        </h1>
        <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl">
          Escreve um verbo em inglês para veres as suas formas principais e praticares com 8
          perguntas adaptadas ao nível{' '}
          <span className="font-semibold text-slate-900 dark:text-slate-100">{level}</span>.
        </p>
      </div>

      {/* Verb Input Form (shown when no active quiz) */}
      {!summary && (
        <div className="p-6 sm:p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
          <form onSubmit={handleSubmitVerb} className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <label htmlFor="verb-input" className="sr-only">
                Verbo em inglês
              </label>
              <input
                id="verb-input"
                type="text"
                value={verbInput}
                onChange={(e) => {
                  setVerbInput(e.target.value);
                  if (invalidVerbMessage) setInvalidVerbMessage(null);
                }}
                placeholder="Escreve um verbo em inglês (ex.: go, make, study)..."
                disabled={isLoading}
                autoComplete="off"
                className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-base focus:outline-none focus:ring-2 focus:ring-sky-600 dark:focus:ring-sky-500 min-h-[44px]"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 active:bg-sky-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>A criar quiz...</span>
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" aria-hidden="true" />
                  <span>Criar quiz</span>
                </>
              )}
            </button>
          </form>

          {/* Suggestions */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            <span>Sugestões:</span>
            {SUGGESTED_VERBS.map((v, idx) => (
              <span key={v} className="inline-flex items-center gap-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setVerbInput(v);
                    void generateQuizForVerb(v);
                  }}
                  className="font-medium text-sky-700 dark:text-sky-400 hover:underline focus-visible:outline-2 focus-visible:outline-sky-600 rounded"
                >
                  {v}
                </button>
                {idx < SUGGESTED_VERBS.length - 1 && <span aria-hidden="true">·</span>}
              </span>
            ))}
          </div>

          {invalidVerbMessage && (
            <div
              role="alert"
              className="flex items-start gap-3 p-4 rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 text-sm"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>{invalidVerbMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-3 p-4 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100 text-sm"
            >
              <XCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {isLoading && (
            <div className="py-6 flex items-center justify-center gap-3 text-sm font-medium text-slate-600 dark:text-slate-300">
              <Loader2 className="w-5 h-5 animate-spin text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>A preparar o resumo do verbo e as 8 perguntas de nível {level}...</span>
            </div>
          )}
        </div>
      )}

      {/* Active Quiz View */}
      {summary && questions.length > 0 && (
        <div className="space-y-6">
          {/* Verb Summary Card */}
          <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Resumo do verbo</span>
                <span aria-hidden="true">·</span>
                <span>Nível {level}</span>
              </div>

              <div className="flex items-center gap-2">
                {ttsAvailable && (
                  <button
                    type="button"
                    onClick={() =>
                      speakEnglish(
                        `${summary.infinitive}, ${summary.simplePast}, ${summary.pastParticiple}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>Ouvir formas</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleNewVerb}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
                >
                  Trocar verbo
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Infinitivo</div>
                <div className="mt-0.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-50">
                  {summary.infinitive}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Passado Simples</div>
                <div className="mt-0.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-50">
                  {summary.simplePast}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Particípio Passado</div>
                <div className="mt-0.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-50">
                  {summary.pastParticiple}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Tradução (PT)</div>
                <div className="mt-0.5 text-base sm:text-lg font-semibold text-sky-700 dark:text-sky-400">
                  {summary.portugueseTranslation}
                </div>
              </div>
            </div>
          </div>

          {/* Question Card or Final Results */}
          {!isFinished && currentQuestion ? (
            <div className="p-6 sm:p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-6">
              {/* Progress Bar & Question Metadata */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {QUESTION_TYPE_LABELS[currentQuestion.type]}
                  </span>
                  <span className="tabular-nums font-medium">
                    Pergunta {currentIndex + 1} de {questions.length}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-600 dark:bg-sky-500 transition-all duration-200"
                    style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
                  />
                </div>
              </div>

              {/* Prompt */}
              <div className="space-y-2">
                <h2 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-50 leading-snug">
                  {currentQuestion.promptPt}
                </h2>
                {currentQuestion.promptEn && (
                  <p className="text-base sm:text-lg text-slate-800 dark:text-slate-200 font-medium pt-1">
                    {currentQuestion.promptEn}
                  </p>
                )}
              </div>

              {/* Type 1: Multiple Choice */}
              {currentQuestion.type === 'multiple_choice' && currentQuestion.options && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentQuestion.options.map((option) => {
                    const isSelected = selectedOption === option;
                    const showResult = Boolean(currentFeedback);
                    const isRightOption = option === currentQuestion.correctAnswer;

                    let optionStyle =
                      'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-sky-500 dark:hover:border-sky-500 text-slate-900 dark:text-slate-100';

                    if (!showResult && isSelected) {
                      optionStyle =
                        'border-sky-600 dark:border-sky-400 bg-sky-50 dark:bg-sky-950/60 text-sky-950 dark:text-sky-100 ring-1 ring-sky-600 dark:ring-sky-400';
                    } else if (showResult && isRightOption) {
                      optionStyle =
                        'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-950 dark:text-emerald-100';
                    } else if (showResult && isSelected && !isRightOption) {
                      optionStyle =
                        'border-rose-500 bg-rose-50 dark:bg-rose-950/60 text-rose-950 dark:text-rose-100';
                    }

                    return (
                      <button
                        key={option}
                        type="button"
                        disabled={showResult}
                        onClick={() => setSelectedOption(option)}
                        className={`text-left px-4 py-3.5 rounded-lg border text-sm sm:text-base font-medium transition-colors min-h-[48px] ${optionStyle}`}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type 2 & 3: Fill in the Blank / Translate */}
              {(currentQuestion.type === 'fill_blank' || currentQuestion.type === 'translate') && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (canCheckAnswer) handleCheckAnswer();
                  }}
                >
                  <label htmlFor="quiz-text-answer" className="sr-only">
                    A tua resposta em inglês
                  </label>
                  <input
                    id="quiz-text-answer"
                    type="text"
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    disabled={Boolean(currentFeedback)}
                    placeholder={
                      currentQuestion.type === 'translate'
                        ? 'Escreve a tradução em inglês...'
                        : 'Escreve a forma verbal correta...'
                    }
                    autoComplete="off"
                    className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-base focus:outline-none focus:ring-2 focus:ring-sky-600 dark:focus:ring-sky-500 disabled:opacity-75 min-h-[48px]"
                  />
                </form>
              )}

              {/* Type 4: Word Order */}
              {currentQuestion.type === 'word_order' && currentQuestion.scrambledWords && (
                <div className="space-y-4">
                  {/* Constructed Sentence Area */}
                  <div className="min-h-[60px] p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center gap-2">
                    {orderedWordIndices.length === 0 ? (
                      <span className="text-sm text-slate-400 dark:text-slate-500">
                        Toca nas palavras abaixo pela ordem correta...
                      </span>
                    ) : (
                      orderedWordIndices.map((wordIdx) => (
                        <button
                          key={`selected-${wordIdx}`}
                          type="button"
                          disabled={Boolean(currentFeedback)}
                          onClick={() => handleToggleWordIndex(wordIdx)}
                          className="px-3 py-1.5 rounded-md border border-sky-500/50 bg-sky-50 dark:bg-sky-950/70 text-sky-950 dark:text-sky-100 text-sm sm:text-base font-medium hover:bg-sky-100 dark:hover:bg-sky-900/70 transition-colors min-h-[40px]"
                        >
                          {currentQuestion.scrambledWords?.[wordIdx]}
                        </button>
                      ))
                    )}
                  </div>

                  {/* Available Word Bank */}
                  <div className="flex flex-wrap items-center gap-2">
                    {currentQuestion.scrambledWords.map((word, idx) => {
                      const isUsed = orderedWordIndices.includes(idx);
                      return (
                        <button
                          key={`bank-${idx}-${word}`}
                          type="button"
                          disabled={isUsed || Boolean(currentFeedback)}
                          onClick={() => handleToggleWordIndex(idx)}
                          className={`px-3.5 py-2 rounded-lg border text-sm sm:text-base font-medium transition-colors min-h-[42px] ${
                            isUsed
                              ? 'border-dashed border-slate-200 dark:border-slate-800 text-slate-300 dark:text-slate-700 bg-transparent cursor-default'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-sky-500 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {word}
                        </button>
                      );
                    })}

                    {orderedWordIndices.length > 0 && !currentFeedback && (
                      <button
                        type="button"
                        onClick={() => setOrderedWordIndices([])}
                        className="ml-auto text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 px-2.5 py-1.5"
                      >
                        Limpar ordem
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Submit / Instant Feedback */}
              {!currentFeedback ? (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={!canCheckAnswer}
                    onClick={handleCheckAnswer}
                    className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed text-white dark:text-slate-900 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                  >
                    Verificar resposta
                  </button>
                </div>
              ) : (
                <div className="space-y-4 pt-2">
                  <div
                    role="status"
                    className={`p-4 rounded-lg border space-y-2 ${
                      currentFeedback.isCorrect
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100'
                        : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm sm:text-base">
                      {currentFeedback.isCorrect ? (
                        <>
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                          <span>Correto!</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                          <span>Incorreto</span>
                        </>
                      )}
                    </div>

                    {!currentFeedback.isCorrect && (
                      <p className="text-sm">
                        <span className="font-medium">Resposta correta:</span>{' '}
                        <span className="font-semibold">{currentQuestion.correctAnswer}</span>
                      </p>
                    )}

                    <p className="text-sm leading-relaxed opacity-95">
                      {currentQuestion.explanationPt}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                  >
                    <span>
                      {currentIndex + 1 >= questions.length
                        ? 'Ver resultado final'
                        : 'Próxima pergunta'}
                    </span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Final Quiz Summary */
            <div className="p-6 sm:p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Resultado do quiz · {summary.infinitive}
                  </div>
                  <h2 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-50">
                    {scorePercent >= 80
                      ? 'Excelente trabalho!'
                      : scorePercent >= 50
                        ? 'Bom progresso!'
                        : 'Continua a praticar!'}
                  </h2>
                </div>

                <div className="flex items-baseline gap-3">
                  <span className="text-3xl sm:text-4xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                    {correctCount} / {questions.length}
                  </span>
                  <span className="text-base font-medium tabular-nums text-slate-500 dark:text-slate-400">
                    ({scorePercent}%)
                  </span>
                </div>
              </div>

              {wrongRecords.length === 0 ? (
                <div className="flex items-center gap-3 p-4 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100 text-sm font-medium">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Acertaste em todas as 8 perguntas!</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Perguntas para rever ({wrongRecords.length})
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {wrongRecords.map((item) => (
                      <div key={item.question.id} className="p-4 space-y-1.5 text-sm">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {QUESTION_TYPE_LABELS[item.question.type]}
                        </div>
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {item.question.promptPt}
                          {item.question.promptEn ? ` — ${item.question.promptEn}` : ''}
                        </p>
                        <p className="text-rose-700 dark:text-rose-400">
                          <span className="font-medium">A tua resposta:</span> {item.userAnswer}
                        </p>
                        <p className="text-emerald-700 dark:text-emerald-400">
                          <span className="font-medium">Resposta correta:</span>{' '}
                          {item.question.correctAnswer}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 pt-0.5">
                          {item.question.explanationPt}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleRepeatQuiz}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>Repetir quiz</span>
                </button>
                <button
                  type="button"
                  onClick={handleNewVerb}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                  <span>Novo verbo</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
