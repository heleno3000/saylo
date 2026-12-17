export interface EvaluatedWord {
  original: string;
  cleanWord: string;
  status: 'correct' | 'missed';
}

export type ReadingVerdict = 'Leste bem' | 'Quase lá' | 'Tens de praticar mais';

export interface ReadingEvaluation {
  words: EvaluatedWord[];
  score: number;
  correctCount: number;
  totalCount: number;
  verdict: ReadingVerdict;
  practiceWords: string[];
}

export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function cleanDisplayWord(word: string): string {
  return word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/**
 * Aligns spoken words against expected text words using Longest Common Subsequence (LCS)
 * so skipping or repeating a word does not misalign the rest of the passage.
 */
export function evaluateReading(originalText: string, transcript: string): ReadingEvaluation {
  const originalTokens = originalText.trim().split(/\s+/).filter(Boolean);
  const spokenTokens = transcript
    .trim()
    .split(/\s+/)
    .map(normalizeWord)
    .filter(Boolean);

  const expectedNorms = originalTokens.map(normalizeWord);
  const m = expectedNorms.length;
  const n = spokenTokens.length;

  // DP table for LCS
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (expectedNorms[i - 1] && expectedNorms[i - 1] === spokenTokens[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack to find which original indices were matched
  const matchedIndices = new Set<number>();
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (expectedNorms[i - 1] && expectedNorms[i - 1] === spokenTokens[j - 1]) {
      matchedIndices.add(i - 1);
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  const words: EvaluatedWord[] = originalTokens.map((token, idx) => ({
    original: token,
    cleanWord: cleanDisplayWord(token) || token,
    status: matchedIndices.has(idx) ? 'correct' : 'missed',
  }));

  const correctCount = words.filter((w) => w.status === 'correct').length;
  const totalCount = words.length;
  const score = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  let verdict: ReadingVerdict = 'Tens de praticar mais';
  if (score >= 80) {
    verdict = 'Leste bem';
  } else if (score >= 55) {
    verdict = 'Quase lá';
  }

  const seenPractice = new Set<string>();
  const practiceWords: string[] = [];
  for (const w of words) {
    if (w.status === 'missed') {
      const key = normalizeWord(w.cleanWord);
      if (key && !seenPractice.has(key)) {
        seenPractice.add(key);
        practiceWords.push(w.cleanWord);
      }
    }
  }

  return {
    words,
    score,
    correctCount,
    totalCount,
    verdict,
    practiceWords,
  };
}
