import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import type {
  CefrLevel,
  DiaryCorrectionResponse,
  DoubtAnswerResponse,
  QuizQuestion,
  ReadingPassageResponse,
  VerbQuizResponse,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_LEVELS = new Set<CefrLevel>(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function isRateLimitError(error: unknown): boolean {
  const errObj = error as { status?: number; statusCode?: number; message?: string } | null;
  if (errObj?.status === 429 || errObj?.statusCode === 429) return true;
  const raw = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    raw.includes('429') ||
    raw.includes('resource_exhausted') ||
    raw.includes('rate limit') ||
    raw.includes('too_many_requests') ||
    raw.includes('quota')
  );
}

function extractGeminiErrorMessage(error: unknown): { status: number; message: string } {
  if (isRateLimitError(error)) {
    return {
      status: 429,
      message: 'Limite de pedidos temporariamente atingido. Aguarda alguns segundos e tenta novamente.',
    };
  }

  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('api key')) {
    return {
      status: 500,
      message: 'A chave da API Gemini não está configurada corretamente nas definições do projeto.',
    };
  }
  return {
    status: 502,
    message: 'Não foi possível comunicar com o serviço de geração de conteúdo. Tenta novamente.',
  };
}

async function runWithRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const raw = err instanceof Error ? err.message.toLowerCase() : '';
    const retryable = raw.includes('503') || raw.includes('500') || raw.includes('timeout') || raw.includes('network');
    if (retries > 0 && retryable) {
      await new Promise((r) => setTimeout(r, 600));
      return runWithRetry(fn, retries - 1);
    }
    throw err;
  }
}

async function createJsonInteraction(params: {
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
}) {
  try {
    return await runWithRetry(() =>
      ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        generation_config: { thinking_level: 'low' },
        system_instruction: params.systemInstruction,
        input: params.input,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
      })
    );
  } catch (err) {
    if (isRateLimitError(err)) {
      return await runWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          store: false,
          system_instruction: params.systemInstruction,
          input: params.input,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        })
      );
    }
    throw err;
  }
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function ensureScrambled(words: string[], correctAnswer: string): string[] {
  const tokens = words.length > 0 ? words : correctAnswer.trim().split(/\s+/);
  if (tokens.length <= 1) return tokens;

  const target = tokens.join(' ');
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = shuffleArray(tokens);
    if (candidate.join(' ') !== target) {
      return candidate;
    }
  }
  return [...tokens.slice(1), tokens[0]];
}

const app = express();
app.use(express.json({ limit: '1mb' }));

app.post('/api/reading/generate', async (req: Request, res: Response) => {
  try {
    const level = req.body?.level as CefrLevel;
    const previousTopics = Array.isArray(req.body?.previousTopics)
      ? req.body.previousTopics.slice(-8).map((t: unknown) => String(t))
      : [];

    if (!ALLOWED_LEVELS.has(level)) {
      res.status(400).json({ message: 'Nível de inglês inválido. Escolhe entre A1 e C2.' });
      return;
    }

    const levelGuidance: Record<CefrLevel, string> = {
      A1: 'Very simple present tense, basic everyday vocabulary, short clear sentences.',
      A2: 'Simple past and present tenses, common everyday expressions, clear sentence structure.',
      B1: 'Intermediate vocabulary, mix of past/present/future tenses, natural conversational flow.',
      B2: 'Upper-intermediate vocabulary, varied complex clauses, idiomatic yet practical everyday phrasing.',
      C1: 'Advanced natural phrasing, nuanced vocabulary and connectors, sophisticated everyday reflection.',
      C2: 'Mastery-level idiomatic prose, subtle stylistic nuance, rich lexical precision on everyday observations.',
    };

    const avoidClause =
      previousTopics.length > 0
        ? `Avoid repeating these recent topics: ${previousTopics.join(', ')}.`
        : '';

    const interaction = await createJsonInteraction({
      systemInstruction:
        'You are an expert English teacher creating reading-aloud practice texts for a European Portuguese (Portugal) learner. Always write the English passage strictly between 55 and 75 words (never under 50 or over 80 words). Use natural, authentic English without any title inside the text. Write the topic label in natural European Portuguese (Portugal), never Brazilian Portuguese.',
      input: `Generate a random everyday English reading passage for CEFR level ${level} (${levelGuidance[level]}). ${avoidClause} Pick an interesting everyday slice-of-life topic (for example: morning routine, ordering coffee, weekend market, train travel, cooking dinner, walking a dog, library visit, rainy afternoon, gardening, bicycle ride, cinema night, local bakery).`,
      schema: {
        type: 'object',
        properties: {
          topicPt: {
            type: 'string',
            description: 'Short topic title in European Portuguese (e.g., "Uma manhã no mercado").',
          },
          text: {
            type: 'string',
            description: 'The English reading passage, strictly between 50 and 80 words.',
          },
        },
        required: ['topicPt', 'text'],
      },
    });

    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      res.status(502).json({ message: 'Não foi possível gerar o texto. Tenta novamente.' });
      return;
    }

    const parsed = JSON.parse(rawOutput) as { topicPt?: string; text?: string };
    const cleanText = (parsed.text ?? '').replace(/\s+/g, ' ').trim();
    const wordCount = cleanText ? cleanText.split(' ').length : 0;

    if (!cleanText || wordCount < 20) {
      res.status(502).json({ message: 'O texto gerado ficou incompleto. Tenta novamente.' });
      return;
    }

    const payload: ReadingPassageResponse = {
      text: cleanText,
      topicPt: (parsed.topicPt ?? 'Tema do dia a dia').trim(),
      wordCount,
    };

    res.json(payload);
  } catch (error) {
    console.error('Error generating reading text:', error);
    const { status, message } = extractGeminiErrorMessage(error);
    res.status(status).json({ message });
  }
});

app.post('/api/verb-quiz/generate', async (req: Request, res: Response) => {
  try {
    const rawVerb = typeof req.body?.verb === 'string' ? req.body.verb.trim() : '';
    const level = req.body?.level as CefrLevel;

    if (!ALLOWED_LEVELS.has(level)) {
      res.status(400).json({ message: 'Nível de inglês inválido. Escolhe entre A1 e C2.' });
      return;
    }

    if (!rawVerb || rawVerb.length > 40 || !/^[a-zA-Z\s'-]+$/.test(rawVerb)) {
      const invalidPayload: VerbQuizResponse = {
        valid: false,
        message: 'Escreve apenas um verbo válido em inglês (por exemplo: go, make, study).',
      };
      res.json(invalidPayload);
      return;
    }

    const interaction = await createJsonInteraction({
      systemInstruction: [
        'You are an expert English teacher helping a speaker of European Portuguese (Portugal) practise English verbs.',
        'CRITICAL LANGUAGE RULE: All Portuguese translations, instructions (promptPt), invalid messages, and explanations (explanationPt) MUST be written in natural European Portuguese (PT-PT, e.g. "tu", "autocarro", "comboio", "pequeno-almoço", "telemóvel", "estou a ler"). NEVER use Brazilian Portuguese ("você", "ônibus", "trem", "celular", "legal", "estou lendo").',
        'Step 1: Verify if the input is a real English verb (base form, phrasal verb, or conjugated English verb; words that are both nouns and verbs like "work", "book", "water", "run" ARE valid verbs). If it is NOT a valid English verb (e.g. a Portuguese word, a pure adjective like "happy", a pure noun like "table", or nonsense), set isValidVerb=false and write a friendly PT-PT message in invalidReasonPt asking the user to try another verb.',
        'Step 2: If valid, normalize to the base infinitive in summary (e.g. "to go"), simplePast ("went"), pastParticiple ("gone"), and portugueseTranslation (in PT-PT, e.g. "ir").',
        'Step 3: Create EXACTLY 8 quiz questions adapted to CEFR level ' + level + ' focusing on this verb, with EXACTLY 2 of each of these 4 types:',
        '  1. "multiple_choice" (2 questions): promptPt in PT-PT asking to choose the right form/tense, promptEn with "___" blank, 4 distinct options, correctAnswer matching one option exactly.',
        '  2. "fill_blank" (2 questions): promptPt in PT-PT giving tense/context hint (without giving away the answer!), promptEn with "___" blank, correctAnswer (just the missing verb form/words), acceptedAnswers array.',
        '  3. "translate" (2 questions): promptPt is a short natural European Portuguese sentence using this verb (do NOT include the English answer in promptPt), promptEn empty string "", correctAnswer is the English sentence, acceptedAnswers has 2-4 natural valid English equivalents (e.g. contractions vs full forms).',
        '  4. "word_order" (2 questions): promptPt in PT-PT ("Ordena as palavras para formar uma frase correta:"), promptEn empty string "", correctAnswer is a natural English sentence using this verb (5 to 10 words), scrambledWords is an array containing the exact space-separated words of correctAnswer in shuffled order.',
        'Every question MUST have a clear, concise explanationPt in European Portuguese explaining why the answer is right.',
      ].join('\n'),
      input: `Target input word: "${rawVerb}". CEFR Level: ${level}.`,
      schema: {
        type: 'object',
        properties: {
          isValidVerb: { type: 'boolean' },
          invalidReasonPt: { type: 'string' },
          summary: {
            type: 'object',
            properties: {
              infinitive: { type: 'string' },
              simplePast: { type: 'string' },
              pastParticiple: { type: 'string' },
              portugueseTranslation: { type: 'string' },
            },
            required: ['infinitive', 'simplePast', 'pastParticiple', 'portugueseTranslation'],
          },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                type: {
                  type: 'string',
                  enum: ['multiple_choice', 'fill_blank', 'translate', 'word_order'],
                },
                promptPt: { type: 'string' },
                promptEn: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                scrambledWords: { type: 'array', items: { type: 'string' } },
                correctAnswer: { type: 'string' },
                acceptedAnswers: { type: 'array', items: { type: 'string' } },
                explanationPt: { type: 'string' },
              },
              required: ['id', 'type', 'promptPt', 'correctAnswer', 'explanationPt'],
            },
          },
        },
        required: ['isValidVerb'],
      },
    });

    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      res.status(502).json({ message: 'Não foi possível gerar o quiz. Tenta novamente.' });
      return;
    }

    const parsed = JSON.parse(rawOutput) as {
      isValidVerb?: boolean;
      invalidReasonPt?: string;
      summary?: {
        infinitive: string;
        simplePast: string;
        pastParticiple: string;
        portugueseTranslation: string;
      };
      questions?: QuizQuestion[];
    };

    if (!parsed.isValidVerb || !parsed.summary || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      const invalidPayload: VerbQuizResponse = {
        valid: false,
        message:
          parsed.invalidReasonPt?.trim() ||
          `"${rawVerb}" não parece ser um verbo inglês válido. Tenta outro verbo, por exemplo: go, speak, write.`,
      };
      res.json(invalidPayload);
      return;
    }

    const normalizedQuestions: QuizQuestion[] = parsed.questions.slice(0, 8).map((q, index) => {
      const base: QuizQuestion = {
        id: q.id || `q-${index + 1}`,
        type: q.type,
        promptPt: q.promptPt,
        promptEn: q.promptEn || '',
        correctAnswer: q.correctAnswer.trim(),
        explanationPt: q.explanationPt,
      };

      if (q.type === 'multiple_choice') {
        const opts = Array.isArray(q.options) && q.options.length > 0 ? q.options : [q.correctAnswer];
        if (!opts.includes(base.correctAnswer)) {
          opts[0] = base.correctAnswer;
        }
        base.options = shuffleArray(opts);
      } else if (q.type === 'word_order') {
        const words = Array.isArray(q.scrambledWords) && q.scrambledWords.length > 1
          ? q.scrambledWords
          : base.correctAnswer.split(/\s+/);
        base.scrambledWords = ensureScrambled(words, base.correctAnswer);
      } else {
        const accepted = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [];
        if (!accepted.includes(base.correctAnswer)) {
          accepted.unshift(base.correctAnswer);
        }
        base.acceptedAnswers = accepted;
      }

      return base;
    });

    const mixedQuestions = shuffleArray(normalizedQuestions);

    const payload: VerbQuizResponse = {
      valid: true,
      summary: parsed.summary,
      questions: mixedQuestions,
    };

    res.json(payload);
  } catch (error) {
    console.error('Error generating verb quiz:', error);
    const { status, message } = extractGeminiErrorMessage(error);
    res.status(status).json({ message });
  }
});

app.post('/api/diary/correct', async (req: Request, res: Response) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const level = req.body?.level as CefrLevel;

    if (!ALLOWED_LEVELS.has(level)) {
      res.status(400).json({ message: 'Nível de inglês inválido. Escolhe entre A1 e C2.' });
      return;
    }

    if (!rawText || rawText.length > 4000) {
      res.status(400).json({
        message: 'Escreve um texto de diário válido (entre 1 e 4000 caracteres).',
      });
      return;
    }

    const interaction = await createJsonInteraction({
      systemInstruction: [
        'You are an encouraging, expert English writing coach helping a speaker of European Portuguese (Portugal) improve their daily English diary.',
        'CRITICAL LANGUAGE RULE: Write feedbackPt and highlights strictly in natural European Portuguese (PT-PT, e.g. "tu", "estás a escrever", "pequeno-almoço", "autocarro", "telemóvel"). NEVER use Brazilian Portuguese ("você", "legal", "estou escrevendo").',
        `Adapt the naturalness and polish of correctedText to CEFR level ${level}, keeping the writer's personal voice, meaning, and tone.`,
        'Fix grammar, spelling, punctuation, verb tenses, prepositions, and awkward phrasing.',
        'If the original text is already completely correct, say so warmly in feedbackPt and keep highlights concise with positive style notes or optional refinements.',
      ].join('\n'),
      input: `Learner's CEFR level: ${level}\nDiary entry:\n${rawText}`,
      schema: {
        type: 'object',
        properties: {
          correctedText: {
            type: 'string',
            description: 'The corrected, natural English version of the diary entry.',
          },
          feedbackPt: {
            type: 'string',
            description: 'A brief, encouraging overall evaluation in European Portuguese.',
          },
          highlights: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Up to 10 clear explanations in European Portuguese showing what was corrected and why (e.g., "\\"I go yesterday\\" → \\"I went yesterday\\": no passado simples usamos \\"went\\".").',
          },
        },
        required: ['correctedText', 'feedbackPt', 'highlights'],
      },
    });

    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      res.status(502).json({ message: 'Não foi possível corrigir o texto. Tenta novamente.' });
      return;
    }

    const parsed = JSON.parse(rawOutput) as Partial<DiaryCorrectionResponse>;
    const correctedText = (parsed.correctedText ?? rawText).trim().slice(0, 4000);
    const feedbackPt = (parsed.feedbackPt ?? 'Texto revisto com sucesso.').trim().slice(0, 2000);
    const highlights = Array.isArray(parsed.highlights)
      ? parsed.highlights
          .map((item) => String(item).trim().slice(0, 500))
          .filter(Boolean)
          .slice(0, 15)
      : [];

    const payload: DiaryCorrectionResponse = {
      correctedText,
      feedbackPt,
      highlights,
    };

    res.json(payload);
  } catch (error) {
    console.error('Error correcting diary entry:', error);
    const { status, message } = extractGeminiErrorMessage(error);
    res.status(status).json({ message });
  }
});

app.post('/api/doubts/ask', async (req: Request, res: Response) => {
  try {
    const rawQuestion = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const level = req.body?.level as CefrLevel;

    if (!ALLOWED_LEVELS.has(level)) {
      res.status(400).json({ message: 'Nível de inglês inválido. Escolhe entre A1 e C2.' });
      return;
    }

    if (!rawQuestion || rawQuestion.length > 1500) {
      res.status(400).json({
        message: 'Escreve uma dúvida válida (entre 1 e 1500 caracteres).',
      });
      return;
    }

    const interaction = await createJsonInteraction({
      systemInstruction: [
        'You are a patient, knowledgeable English tutor answering questions for a speaker of European Portuguese (Portugal).',
        'CRITICAL LANGUAGE RULE: All explanations in answerPt and Portuguese translations in examples MUST be written in natural European Portuguese (PT-PT, e.g. "tu", "autocarro", "comboio", "pequeno-almoço", "telemóvel", "estou a fazer"). NEVER use Brazilian Portuguese ("você", "ônibus", "trem", "celular", "legal").',
        `Adapt the depth and clarity of your explanation to CEFR level ${level}.`,
        'Provide a clear, practical explanation in answerPt and up to 5 natural English example sentences with European Portuguese translations in examples.',
      ].join('\n'),
      input: `Learner's CEFR level: ${level}\nQuestion: ${rawQuestion}`,
      schema: {
        type: 'object',
        properties: {
          answerPt: {
            type: 'string',
            description: 'Clear, helpful explanation in European Portuguese.',
          },
          examples: {
            type: 'array',
            items: { type: 'string' },
            description: 'Up to 5 practical examples formatted as "English sentence — Tradução em português".',
          },
        },
        required: ['answerPt', 'examples'],
      },
    });

    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      res.status(502).json({ message: 'Não foi possível responder à tua dúvida. Tenta novamente.' });
      return;
    }

    const parsed = JSON.parse(rawOutput) as Partial<DoubtAnswerResponse>;
    const answerPt = (parsed.answerPt ?? '').trim().slice(0, 4000);
    if (!answerPt) {
      res.status(502).json({ message: 'A resposta ficou incompleta. Tenta novamente.' });
      return;
    }

    const examples = Array.isArray(parsed.examples)
      ? parsed.examples
          .map((item) => String(item).trim().slice(0, 400))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const payload: DoubtAnswerResponse = {
      answerPt,
      examples,
    };

    res.json(payload);
  } catch (error) {
    console.error('Error answering doubt:', error);
    const { status, message } = extractGeminiErrorMessage(error);
    res.status(status).json({ message });
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
