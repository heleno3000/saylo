import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  RefreshCw,
  RotateCcw,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import type { CefrLevel, ReadingPassageResponse } from '../types.ts';
import { evaluateReading, type ReadingEvaluation } from '../utils/speechDiff.ts';
import { isSpeechSynthesisSupported, speakEnglish, stopSpeaking } from '../utils/tts.ts';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface ReadingExerciseProps {
  level: CefrLevel;
  onReadingCompleted: (score: number) => void;
}

export function ReadingExercise({ level, onReadingCompleted }: ReadingExerciseProps) {
  const [passage, setPassage] = useState<ReadingPassageResponse | null>(null);
  const [previousTopics, setPreviousTopics] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isSpeakingPassage, setIsSpeakingPassage] = useState(false);
  const [speakingWord, setSpeakingWord] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [finalTranscript, setFinalTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<ReadingEvaluation | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const shouldKeepRecordingRef = useRef(false);
  const finalTranscriptRef = useRef('');
  const interimTranscriptRef = useRef('');

  const speechRecognitionAvailable = getSpeechRecognitionConstructor() !== null;
  const ttsAvailable = isSpeechSynthesisSupported();

  useEffect(() => {
    return () => {
      shouldKeepRecordingRef.current = false;
      recognitionRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  const stopRecordingSession = () => {
    shouldKeepRecordingRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already-stopped recognition errors
      }
      recognitionRef.current = null;
    }
    setIsRecording(false);
  };

  const handleGenerateText = async () => {
    stopRecordingSession();
    stopSpeaking();
    setIsSpeakingPassage(false);
    setSpeakingWord(null);
    setIsLoading(true);
    setErrorMessage(null);
    setMicError(null);
    setEvaluation(null);
    setFinalTranscript('');
    setInterimTranscript('');
    finalTranscriptRef.current = '';
    interimTranscriptRef.current = '';

    try {
      const response = await fetch('/api/reading/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level, previousTopics }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || 'Não foi possível gerar o texto.');
      }

      const generated = data as ReadingPassageResponse;
      setPassage(generated);
      setPreviousTopics((prev) => [...prev.slice(-7), generated.topicPt]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Ocorreu um erro ao gerar o texto. Tenta novamente.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleListenPassage = () => {
    if (!passage) return;
    if (isSpeakingPassage) {
      stopSpeaking();
      setIsSpeakingPassage(false);
      return;
    }
    setSpeakingWord(null);
    speakEnglish(passage.text, {
      onStart: () => setIsSpeakingPassage(true),
      onEnd: () => setIsSpeakingPassage(false),
      onError: () => setIsSpeakingPassage(false),
    });
  };

  const handleListenWord = (word: string) => {
    setIsSpeakingPassage(false);
    speakEnglish(word, {
      rate: 0.85,
      onStart: () => setSpeakingWord(word),
      onEnd: () => setSpeakingWord(null),
      onError: () => setSpeakingWord(null),
    });
  };

  const handleStartReading = () => {
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) return;

    stopSpeaking();
    setIsSpeakingPassage(false);
    setSpeakingWord(null);
    setMicError(null);
    setEvaluation(null);
    setFinalTranscript('');
    setInterimTranscript('');
    finalTranscriptRef.current = '';
    interimTranscriptRef.current = '';

    const startInstance = () => {
      const recognition = new RecognitionCtor();
      recognition.lang = 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let newFinals = '';
        let newInterim = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          if (result.isFinal) {
            newFinals += (newFinals ? ' ' : '') + text.trim();
          } else {
            newInterim += (newInterim ? ' ' : '') + text.trim();
          }
        }

        if (newFinals) {
          const combined = [finalTranscriptRef.current, newFinals]
            .filter(Boolean)
            .join(' ')
            .trim();
          finalTranscriptRef.current = combined;
          setFinalTranscript(combined);
        }

        interimTranscriptRef.current = newInterim;
        setInterimTranscript(newInterim);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          shouldKeepRecordingRef.current = false;
          setIsRecording(false);
          setMicError(
            'O acesso ao microfone foi recusado. Autoriza o microfone nas definições do navegador e tenta novamente.'
          );
        } else if (event.error === 'audio-capture') {
          shouldKeepRecordingRef.current = false;
          setIsRecording(false);
          setMicError('Não foi encontrado nenhum microfone ligado a este dispositivo.');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          setMicError('Ocorreu um problema com o reconhecimento de voz. Tenta novamente.');
        }
      };

      recognition.onend = () => {
        if (shouldKeepRecordingRef.current) {
          try {
            startInstance();
          } catch {
            shouldKeepRecordingRef.current = false;
            setIsRecording(false);
          }
        } else {
          setIsRecording(false);
        }
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        shouldKeepRecordingRef.current = false;
        setIsRecording(false);
        setMicError('Não foi possível iniciar o microfone. Tenta novamente.');
      }
    };

    shouldKeepRecordingRef.current = true;
    setIsRecording(true);
    startInstance();
  };

  const handleFinishReading = () => {
    stopRecordingSession();
    if (!passage) return;

    const fullSpokenText = [finalTranscriptRef.current, interimTranscriptRef.current]
      .filter(Boolean)
      .join(' ')
      .trim();

    setFinalTranscript(fullSpokenText);
    setInterimTranscript('');

    const result = evaluateReading(passage.text, fullSpokenText);
    setEvaluation(result);
    onReadingCompleted(result.score);
  };

  const handleRetrySameText = () => {
    stopRecordingSession();
    stopSpeaking();
    setIsSpeakingPassage(false);
    setSpeakingWord(null);
    setEvaluation(null);
    setMicError(null);
    setFinalTranscript('');
    setInterimTranscript('');
    finalTranscriptRef.current = '';
    interimTranscriptRef.current = '';
  };

  const liveTranscript = [finalTranscript, interimTranscript].filter(Boolean).join(' ').trim();

  return (
    <section className="space-y-6" aria-label="Exercício de leitura em voz alta">
      {/* Section Header & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
            Leitura em Voz Alta
          </h1>
          <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl">
            Gera um texto curto adequado ao nível{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">{level}</span>, ouve a
            pronúncia modelo e lê em voz alta para receberes avaliação palavra a palavra.
          </p>
        </div>

        <button
          type="button"
          onClick={handleGenerateText}
          disabled={isLoading}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 active:bg-sky-800 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 min-h-[44px]"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>A gerar texto...</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Novo texto</span>
            </>
          )}
        </button>
      </div>

      {/* Browser SpeechRecognition unsupported notice */}
      {!speechRecognitionAvailable && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <div className="text-sm leading-relaxed">
            <p className="font-semibold">Reconhecimento de voz indisponível neste navegador</p>
            <p className="mt-1 text-amber-900/90 dark:text-amber-200/90">
              O teu navegador atual não suporta a API de reconhecimento de voz (SpeechRecognition).
              Para gravares a tua leitura e receberes a avaliação, recomendamos que abras esta página no{' '}
              <span className="font-semibold">Google Chrome</span>. Ainda podes gerar textos e ouvir a
              pronúncia modelo normalmente.
            </p>
          </div>
        </div>
      )}

      {/* Generation Error */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100"
        >
          <XCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-semibold">Não foi possível carregar o texto</p>
            <p className="mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="p-8 sm:p-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col items-center justify-center text-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            A preparar um novo texto de nível {level}...
          </p>
        </div>
      )}

      {/* Empty Initial State */}
      {!isLoading && !passage && !errorMessage && (
        <div className="p-8 sm:p-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Pronto para praticar a leitura?
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
            Carrega em <span className="font-semibold text-slate-900 dark:text-slate-100">Novo texto</span>{' '}
            para gerar uma pequena história ou situação do dia a dia em inglês entre 50 e 80 palavras.
          </p>
          <button
            type="button"
            onClick={handleGenerateText}
            className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Novo texto</span>
          </button>
        </div>
      )}

      {/* Active Passage Card */}
      {!isLoading && passage && (
        <div className="space-y-6">
          <div className="p-6 sm:p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {/* Unboxed Metadata Line */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-200">{passage.topicPt}</span>
                <span aria-hidden="true">·</span>
                <span>Nível {level}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{passage.wordCount} palavras</span>
              </div>

              <button
                type="button"
                onClick={handleListenPassage}
                disabled={!ttsAvailable}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] disabled:opacity-50"
              >
                {isSpeakingPassage ? (
                  <>
                    <Square className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>Parar áudio</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>Ouvir</span>
                  </>
                )}
              </button>
            </div>

            {/* Passage Text (Either raw or evaluated word-by-word) */}
            {!evaluation ? (
              <p className="mt-6 text-lg sm:text-xl leading-relaxed text-slate-900 dark:text-slate-100 tracking-normal">
                {passage.text}
              </p>
            ) : (
              <div className="mt-6 space-y-4">
                <p
                  className="text-lg sm:text-xl leading-relaxed tracking-normal flex flex-wrap gap-x-1.5 gap-y-2"
                  aria-label="Resultado da leitura palavra a palavra"
                >
                  {evaluation.words.map((w, idx) => (
                    <span
                      key={`${idx}-${w.original}`}
                      className={
                        w.status === 'correct'
                          ? 'px-1.5 py-0.5 rounded bg-emerald-100/90 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 font-medium'
                          : 'px-1.5 py-0.5 rounded bg-rose-100/90 dark:bg-rose-950/70 text-rose-900 dark:text-rose-200 font-medium underline decoration-rose-500/70 decoration-wavy underline-offset-4'
                      }
                    >
                      {w.original}
                    </span>
                  ))}
                </p>

                {/* Accessible Legend */}
                <div className="flex flex-wrap items-center gap-5 pt-2 text-xs text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Lida corretamente</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                    <span>Em falta ou mal pronunciada</span>
                  </span>
                </div>
              </div>
            )}

            {/* Recording Controls */}
            {!evaluation && (
              <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={handleStartReading}
                      disabled={!speechRecognitionAvailable}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed min-h-[44px]"
                    >
                      <Mic className="w-4 h-4" aria-hidden="true" />
                      <span>Começar a ler</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleFinishReading}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                    >
                      <Square className="w-4 h-4" aria-hidden="true" />
                      <span>Terminar</span>
                    </button>
                  )}

                  {isRecording && (
                    <span className="text-sm font-medium text-rose-600 dark:text-rose-400">
                      A ouvir o teu microfone (en-US)... Lê o texto em voz alta.
                    </span>
                  )}
                </div>

                {micError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-800 dark:text-rose-200"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{micError}</span>
                  </div>
                )}

                {/* Live Transcript Area */}
                {(isRecording || liveTranscript) && (
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      Transcrição em direto
                    </div>
                    <p className="text-sm sm:text-base text-slate-800 dark:text-slate-200 min-h-[1.5rem] leading-relaxed">
                      {liveTranscript ? (
                        liveTranscript
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500 italic">
                          Começa a falar em inglês...
                        </span>
                      )}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Evaluation Summary & Practice List */}
          {evaluation && (
            <div className="p-6 sm:p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Avaliação da leitura
                  </div>
                  <div className="mt-1 flex items-center gap-2.5">
                    {evaluation.verdict === 'Leste bem' && (
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    )}
                    {evaluation.verdict === 'Quase lá' && (
                      <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                    )}
                    {evaluation.verdict === 'Tens de praticar mais' && (
                      <XCircle className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                    )}
                    <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-50">
                      {evaluation.verdict}
                    </h2>
                  </div>
                </div>

                <div className="flex items-baseline gap-3">
                  <span className="text-3xl sm:text-4xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                    {evaluation.score}%
                  </span>
                  <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                    ({evaluation.correctCount} de {evaluation.totalCount} palavras)
                  </span>
                </div>
              </div>

              {/* Words to practise */}
              {evaluation.practiceWords.length > 0 ? (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Palavras para praticar ({evaluation.practiceWords.length})
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Clica em «Ouvir» para escutares a pronúncia correta de cada palavra.
                  </p>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {evaluation.practiceWords.map((word) => (
                      <div
                        key={word}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      >
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {word}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleListenWord(word)}
                          disabled={!ttsAvailable}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors whitespace-nowrap shrink-0 min-h-[36px] disabled:opacity-50"
                        >
                          <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{speakingWord === word ? 'A ouvir...' : 'Ouvir'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-emerald-700 dark:text-emerald-300 font-medium">
                  Excelente! Leste todas as palavras do texto corretamente.
                </p>
              )}

              {/* What the browser heard */}
              <div className="pt-2">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  O que foi captado pelo microfone
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
                  {finalTranscript || 'Não foi detetada nenhuma fala.'}
                </p>
              </div>

              {/* Action buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleRetrySameText}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>Tentar novamente</span>
                </button>
                <button
                  type="button"
                  onClick={handleGenerateText}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Novo texto</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
