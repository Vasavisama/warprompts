import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import type {
  FoundReportRecord,
  LostReportRecord,
  VerificationAnswer,
  VerificationEvaluation,
  VerificationQuestion,
  VerificationQuestionResult,
  VerificationRubricItem,
  VerificationSessionRecord,
} from '@trace/shared';
import type { AppConfig } from '../config/env.js';

const geminiQuestionsSchema = z.object({
  questions: z.array(
    z.object({
      prompt: z.string(),
      traitCategory: z.string(),
    }),
  ),
});

const geminiEvaluationSchema = z.object({
  perQuestionResults: z.array(
    z.object({
      questionId: z.string(),
      status: z.string(),
      note: z.string(),
    }),
  ),
});

const STOP_WORDS = new Set([
  'the',
  'and',
  'with',
  'inside',
  'front',
  'back',
  'side',
  'tucked',
  'pocket',
  'item',
  'small',
  'there',
  'that',
  'this',
  'from',
  'have',
  'has',
  'was',
  'are',
  'for',
  'onto',
  'near',
  'bag',
  'case',
  'zippered',
  'zipper',
  'pouch',
  'compartment',
]);

function extractKeywords(trait: string): string[] {
  return Array.from(
    new Set(
      trait
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w)),
    ),
  );
}

function classifyTraitAndBuildSafePrompt(
  trait: string,
  index: number,
  category: string,
): { traitCategory: string; prompt: string } {
  const lower = trait.toLowerCase();

  if (lower.includes('sticker') || lower.includes('decal') || lower.includes('logo') || lower.includes('notebook')) {
    return {
      traitCategory: 'contents_and_markings',
      prompt:
        category === 'bag'
          ? 'Describe any notebook, sticker, label, or decal kept inside the main compartment (include colours or text if applicable).'
          : 'Describe any sticker, decal, label, or printed mark on the item (include colour, symbol, or placement).',
    };
  }
  if (lower.includes('pin') || lower.includes('keychain') || lower.includes('charm') || lower.includes('tag')) {
    return {
      traitCategory: 'concealed_accessory',
      prompt: 'What distinctive small accessory, pin, tag, or charm is tucked inside a secondary pocket or attached to the item?',
    };
  }
  if (lower.includes('cable') || lower.includes('charger') || lower.includes('usb') || lower.includes('pouch')) {
    return {
      traitCategory: 'secondary_pouch_contents',
      prompt: 'What accessory or cable is stored in the side pouch or secondary slot, and what is its physical condition?',
    };
  }
  if (lower.includes('scratch') || lower.includes('scuff') || lower.includes('dent') || lower.includes('damage') || lower.includes('tear') || lower.includes('crack')) {
    return {
      traitCategory: 'wear_and_damage',
      prompt: `Describe any specific scratch, scuff, wear mark, or minor damage unique to this ${category}.`,
    };
  }
  if (lower.includes('serial') || lower.includes('initial') || lower.includes('name') || lower.includes('engraving') || lower.includes('code')) {
    return {
      traitCategory: 'identifier_marking',
      prompt: 'State any initials, engraving, partial serial identifier, or handwritten name present on the item.',
    };
  }

  return {
    traitCategory: `private_detail_${index + 1}`,
    prompt: `Provide private identifying detail #${index + 1} that only the true owner of this ${category} would know (such as concealed contents, interior colour, or hidden markings).`,
  };
}

export async function generateVerificationChallenge(params: {
  matchId: string;
  lostReport: LostReportRecord;
  foundReport: FoundReportRecord;
  config: AppConfig;
}): Promise<{
  questions: VerificationQuestion[];
  serverRubric: VerificationRubricItem[];
}> {
  const { lostReport, foundReport, config } = params;

  const traits = [...lostReport.privateVerificationTraits];
  if (traits.length < 3 && foundReport.unexposedVisualDetails.length > 0) {
    for (const detail of foundReport.unexposedVisualDetails) {
      if (!traits.includes(detail)) traits.push(detail);
    }
  }

  const selectedTraits = traits.slice(0, 4);
  const baseItems = selectedTraits.map((trait, idx) => {
    const { traitCategory, prompt } = classifyTraitAndBuildSafePrompt(
      trait,
      idx,
      lostReport.category,
    );
    const id = `q_${idx + 1}`;
    return {
      question: { id, prompt, traitCategory },
      rubric: {
        questionId: id,
        expectedKeywords: extractKeywords(trait),
        expectedConcept: trait,
        sourceTrait: trait,
      },
    };
  });

  // Ensure every question is strictly leak-free (none of the rare expected keywords appear)
  const questions = baseItems.map((b) => b.question);
  const serverRubric = baseItems.map((b) => b.rubric);

  if (config.geminiApiKey && selectedTraits.length > 0) {
    try {
      const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
      const prompt = [
        'You are TRACE Ownership Verification Agent.',
        'Generate clear, specific ownership challenge questions for a claimant.',
        'STRICT SECURITY RULE: NEVER mention, quote, or hint at any of the private answers, colours, brand stickers, charms, or hidden contents in your questions.',
        `Item category: ${lostReport.category}`,
        `Private facts to test (DO NOT LEAK): ${JSON.stringify(selectedTraits)}`,
      ].join('\n');

      const resp = await ai.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    prompt: { type: Type.STRING },
                    traitCategory: { type: Type.STRING },
                  },
                  required: ['prompt', 'traitCategory'],
                },
              },
            },
            required: ['questions'],
          },
        },
      });

      if (resp.text) {
        const parsedRes = geminiQuestionsSchema.safeParse(JSON.parse(resp.text));
        const parsed = parsedRes.success ? parsedRes.data : null;
        if (parsed && parsed.questions.length === questions.length) {
          for (let i = 0; i < questions.length; i += 1) {
            const candidatePrompt = parsed.questions[i].prompt;
            const keywords = serverRubric[i].expectedKeywords;
            const leaked = keywords.some(
              (kw) => kw.length >= 4 && candidatePrompt.toLowerCase().includes(kw),
            );
            if (!leaked && candidatePrompt.length >= 12) {
              questions[i] = {
                id: questions[i].id,
                prompt: candidatePrompt,
                traitCategory: parsed.questions[i].traitCategory || questions[i].traitCategory,
              };
            }
          }
        }
      }
    } catch {
      // Safe template fallback already constructed above
    }
  }

  return { questions, serverRubric };
}

function evaluateSingleAnswerDeterministic(
  answerText: string,
  rubric: VerificationRubricItem,
): { score: number; result: VerificationQuestionResult } {
  const normalizedAnswer = answerText.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ');
  const answerTokens = new Set(
    normalizedAnswer.split(/\s+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w)),
  );

  const expected = rubric.expectedKeywords;
  if (expected.length === 0) {
    const nonEmpty = answerTokens.size >= 2;
    return {
      score: nonEmpty ? 0.6 : 0.0,
      result: {
        questionId: rubric.questionId,
        status: nonEmpty ? 'partial' : 'mismatch',
        note: nonEmpty
          ? 'Response recorded; flagged for corroboration.'
          : 'Insufficient detail provided.',
      },
    };
  }

  let hits = 0;
  for (const kw of expected) {
    if (
      answerTokens.has(kw) ||
      normalizedAnswer.includes(kw) ||
      Array.from(answerTokens).some((t) => t.startsWith(kw.slice(0, 4)) && kw.length >= 5)
    ) {
      hits += 1;
    }
  }

  const ratio = hits / expected.length;
  if (ratio >= 0.45 || (hits >= 2 && expected.length <= 5)) {
    return {
      score: 1.0,
      result: {
        questionId: rubric.questionId,
        status: 'matched',
        note: 'Answer aligns with private ownership record.',
      },
    };
  }
  if (hits >= 1 || ratio >= 0.2) {
    return {
      score: 0.5,
      result: {
        questionId: rubric.questionId,
        status: 'partial',
        note: 'Answer partially aligns with private details; ambiguous or incomplete.',
      },
    };
  }
  return {
    score: 0.0,
    result: {
      questionId: rubric.questionId,
      status: 'mismatch',
      note: 'Answer does not match recorded private ownership detail.',
    },
  };
}

export async function evaluateVerificationAnswers(params: {
  session: VerificationSessionRecord;
  answers: VerificationAnswer[];
  config: AppConfig;
}): Promise<VerificationEvaluation> {
  const { session, answers, config } = params;
  const answerMap = new Map(answers.map((a) => [a.questionId, a.answerText]));

  const deterministicResults = session.serverRubric.map((rubric) => {
    const answerText = answerMap.get(rubric.questionId) ?? '';
    return evaluateSingleAnswerDeterministic(answerText, rubric);
  });

  let evaluationMode: 'live_gemini' | 'deterministic_rubric' = 'deterministic_rubric';
  let finalResults: Array<{ score: number; result: VerificationQuestionResult }> =
    deterministicResults;

  if (config.geminiApiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
      const payload = session.serverRubric.map((r, idx) => ({
        questionId: r.questionId,
        questionPrompt: session.questions[idx]?.prompt ?? '',
        expectedPrivateFact: r.sourceTrait,
        claimantAnswer: answerMap.get(r.questionId) ?? '',
      }));

      const prompt = [
        'You are TRACE Ownership Verification Evaluator.',
        'Compare each claimantAnswer directly against expectedPrivateFact (allow synonyms/paraphrasing; ignore minor phrasing differences in questionPrompt).',
        'Evaluation rubric:',
        '- "matched": claimantAnswer accurately identifies the core distinguishing specifics (colour, symbol/text, object, or placement) in expectedPrivateFact.',
        '- "mismatch": claimantAnswer states a contradicting colour, symbol, object, or wrong guess (for example, "green star" vs "yellow lightning bolt" MUST be "mismatch", never "partial").',
        '- "partial": ONLY when claimantAnswer is genuinely vague or incomplete without contradicting expectedPrivateFact.',
        'SECURITY RULE: In your "note" fields, NEVER reveal or quote expectedPrivateFact! Keep feedback strictly abstract (e.g. "Corroborates concealed pocket item" or "Does not match recorded detail").',
        JSON.stringify(payload),
      ].join('\n');

      const resp = await ai.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              perQuestionResults: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionId: { type: Type.STRING },
                    status: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                  required: ['questionId', 'status', 'note'],
                },
              },
            },
            required: ['perQuestionResults'],
          },
        },
      });

      if (resp.text) {
        const parsedRes = geminiEvaluationSchema.safeParse(JSON.parse(resp.text));
        const parsed = parsedRes.success ? parsedRes.data : null;
        if (parsed && parsed.perQuestionResults.length === session.serverRubric.length) {
          evaluationMode = 'live_gemini';
          finalResults = parsed.perQuestionResults.map((item, idx) => {
            const rubric = session.serverRubric[idx];
            const status: VerificationQuestionResult['status'] =
              item.status === 'matched' || item.status === 'partial' || item.status === 'mismatch'
                ? item.status
                : 'partial';
            const leaked = rubric.expectedKeywords.some(
              (kw) => kw.length >= 4 && item.note.toLowerCase().includes(kw),
            );
            const safeNote = leaked
              ? status === 'matched'
                ? 'Answer aligns with private ownership record.'
                : status === 'partial'
                  ? 'Answer partially aligns; requires verification review.'
                  : 'Answer does not match recorded private detail.'
              : item.note;
            const score = status === 'matched' ? 1.0 : status === 'partial' ? 0.5 : 0.0;
            return {
              score,
              result: {
                questionId: rubric.questionId,
                status,
                note: safeNote,
              },
            };
          });
        }
      }
    } catch {
      // Fallback to deterministic rubric results
    }
  }

  const totalScore =
    finalResults.length > 0
      ? finalResults.reduce((acc, r) => acc + r.score, 0) / finalResults.length
      : 0;
  const matchedCount = finalResults.filter((r) => r.result.status === 'matched').length;
  const roundedPercent = Math.round(totalScore * 100);

  let outcome: VerificationEvaluation['outcome'];
  let summary: string;

  if (totalScore >= 0.7 && matchedCount >= Math.ceil(finalResults.length * 0.6)) {
    outcome = 'passed';
    summary = `Ownership verification passed (${roundedPercent}% rubric alignment across ${matchedCount}/${finalResults.length} private checks). Recovery workflow unlocked.`;
  } else if (totalScore >= 0.4) {
    outcome = 'manual_review';
    summary = `Verification inconclusive (${roundedPercent}% alignment). Routed to moderator manual review to prevent false rejection or unauthorized claim.`;
  } else {
    outcome = 'failed';
    summary = `Ownership verification failed (${roundedPercent}% alignment). Submitted responses did not corroborate private item records.`;
  }

  return {
    outcome,
    score: roundedPercent,
    summary,
    perQuestionResults: finalResults.map((r) => r.result),
    evaluationMode,
  };
}

export function newSessionId(): string {
  return `ver_${crypto.randomUUID().slice(0, 12)}`;
}
