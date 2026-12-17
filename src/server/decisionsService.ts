import { GoogleGenAI } from '@google/genai';
import {
  buildDecisionSpec,
  normalizeDecisionResponse,
  type DecisionEvaluateResponse,
  type ValidatedDecisionEvaluateRequest,
} from '../services/geminiDecisions.ts';

export class DecisionsApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'DecisionsApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

let cachedKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;

function getDecisionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new DecisionsApiError(
      503,
      'GEMINI_API_KEY_MISSING',
      'GEMINI_API_KEY не задан на сервере. Добавьте ключ в Secrets, чтобы использовать Gemini Decisions API.',
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export async function executeGeminiDecision(
  req: ValidatedDecisionEvaluateRequest,
): Promise<DecisionEvaluateResponse> {
  const client = getDecisionsClient();
  const spec = buildDecisionSpec(req);
  const t0 = performance.now();

  try {
    const result = await client.decisions.create({
      model: spec.model,
      input: spec.input,
      questions: spec.questions,
    });

    const elapsedMs = performance.now() - t0;
    const rawAnswers = result.answers as
      | Record<
          string,
          {
            type?: string;
            noul?: number;
            choice?: string;
            score?: number;
            confidence?: number;
            probabilities?: Record<string, number>;
            legend?: Record<string, string>;
          }
        >
      | undefined;

    if (!rawAnswers || Object.keys(rawAnswers).length === 0) {
      const feedback =
        'prompt_feedback' in result && result.prompt_feedback
          ? JSON.stringify(result.prompt_feedback)
          : 'empty_answers';
      throw new DecisionsApiError(
        400,
        'DECISION_BLOCKED',
        `Gemini Decisions API отклонил запрос или вернул пустой ответ (${feedback}).`,
      );
    }

    const totalOutputTokens =
      typeof result.usage?.total_output_tokens === 'number' ? result.usage.total_output_tokens : 0;

    return normalizeDecisionResponse(req.mode, rawAnswers, spec, elapsedMs, totalOutputTokens);
  } catch (err: unknown) {
    if (err instanceof DecisionsApiError) {
      throw err;
    }
    const status =
      err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 502;
    const rawMsg = err instanceof Error ? err.message : 'Upstream Gemini Decisions API request failed';
    const cleanMsg = extractReadableUpstreamError(rawMsg);
    if (status === 400) {
      throw new DecisionsApiError(400, 'UPSTREAM_BAD_REQUEST', cleanMsg);
    }
    if (status === 401 || status === 403) {
      throw new DecisionsApiError(
        status,
        'UPSTREAM_AUTH_ERROR',
        `Ошибка ключа Gemini API (${status}): ${cleanMsg}`,
      );
    }
    if (status === 429) {
      throw new DecisionsApiError(429, 'RATE_LIMITED', 'Превышен лимит запросов Gemini Decisions API. Попробуйте чуть позже.');
    }
    throw new DecisionsApiError(status >= 400 && status < 600 ? status : 502, 'UPSTREAM_ERROR', cleanMsg);
  }
}

function extractReadableUpstreamError(rawMsg: string): string {
  const redacted = rawMsg.replace(/key=[^&\s]+/gi, 'key=[redacted]');
  const bodyIdx = redacted.indexOf('{');
  if (bodyIdx >= 0) {
    try {
      const parsed = JSON.parse(redacted.slice(bodyIdx)) as {
        error?: { message?: string };
        message?: string;
      };
      const nested = parsed?.error?.message || parsed?.message;
      if (typeof nested === 'string' && nested.trim().length > 0) {
        return nested.trim().slice(0, 260);
      }
    } catch {
      // Fall back to sanitized text below
    }
  }
  return redacted.slice(0, 260);
}
