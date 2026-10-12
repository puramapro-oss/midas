// Existing MIDAS → SMARANA boundary. No direct SDK or alternative memory.
import 'server-only';
import { smarana, type AskResult, type SmaranaBudget } from '@purama/smarana';
import { parseModelJSON } from './model-json';

export class AIUnavailableError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'AIUnavailableError';
    this.code = code;
  }
}

export interface AIControls {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Existing caller policy, never a new price or an atomic reservation. */
  budget?: SmaranaBudget;
}

type Message = { role: 'user' | 'assistant'; content: string };

export function assertPersonalMemoryAvailable(userId?: string): void {
  // Canonical vendor 0.1.0 automatically reads/writes memory for a userId and
  // exposes neither consent nor revocation. Never drop the ID to bypass this.
  if (userId !== undefined) throw new AIUnavailableError('MEMORY_CONSENT_UNAVAILABLE');
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AIUnavailableError('AI_CANCELLED');
}

function validateInputs(system: string, messages: Message[], maxTokens: number, controls: AIControls): void {
  if (typeof system !== 'string' || !system.trim() || system.length > 100000 ||
      !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192 ||
      !Array.isArray(messages) || messages.length < 1 || messages.length > 21 ||
      messages.some(m => !m || (m.role !== 'user' && m.role !== 'assistant') ||
        typeof m.content !== 'string' || !m.content.trim() || m.content.length > 100000) ||
      messages.at(-1)?.role !== 'user' || messages.reduce((n, m) => n + m.content.length, 0) > 100000) {
    throw new AIUnavailableError('AI_INVALID_INPUT');
  }
  const timeout = controls.timeoutMs ?? 30000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 60000) throw new AIUnavailableError('AI_INVALID_DEADLINE');
  const budget = controls.budget;
  if (budget) {
    if (!Number.isSafeInteger(budget.used) || budget.used < 0 ||
        (budget.limit !== null && (!Number.isSafeInteger(budget.limit) || budget.limit < 0))) {
      throw new AIUnavailableError('AI_INVALID_BUDGET');
    }
    if (budget.limit !== null && budget.used >= budget.limit) throw new AIUnavailableError('AI_BUDGET_EXHAUSTED');
  }
}

/** Same adapter for all consumers; timeout only bounds local waiting. No retry. */
export async function askClaudeWithHistoryResult(
  systemPrompt: string,
  messages: Message[],
  maxTokens = 4096,
  userId?: string,
  controls: AIControls = {},
) {
  const started = performance.now();
  checkAbort(controls.signal);
  validateInputs(systemPrompt, messages, maxTokens, controls);
  assertPersonalMemoryAvailable(userId);
  const prepared = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    const result = await Promise.race<AskResult>([
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new AIUnavailableError('AI_TIMEOUT')), controls.timeoutMs ?? 30000);
        onAbort = () => reject(new AIUnavailableError('AI_CANCELLED'));
        controls.signal?.addEventListener('abort', onAbort, { once: true });
      }),
      Promise.resolve().then(() => {
        checkAbort(controls.signal);
        return smarana.ask({
          appSlug: 'midas',
          system: systemPrompt,
          recentMessages: messages.slice(0, -1),
          message: messages[messages.length - 1].content,
          tier: maxTokens < 2000 ? 'fast' : 'main',
          maxTokens,
          memoryScope: 'midas',
          shareable: false,
          budget: controls.budget,
        });
      }),
    ]);
    const received = performance.now();
    checkAbort(controls.signal);
    if (!result || typeof result.text !== 'string' || !result.text.trim() || result.text.length > 100000 ||
        !Number.isSafeInteger(result.tokensIn) || result.tokensIn < 0 ||
        !Number.isSafeInteger(result.tokensOut) || result.tokensOut < 0) {
      throw new AIUnavailableError('AI_INVALID_RESPONSE');
    }
    return {
      ...result,
      // Vendor does not expose stop_reason/refusal or exclusive provider time.
      completionVerified: false as const,
      timings: {
        localPreparationMs: prepared - started,
        adapterWaitMs: received - prepared,
        providerMs: null,
        localRestitutionMs: performance.now() - received,
      },
    };
  } catch (error) {
    if (error instanceof AIUnavailableError) throw error;
    throw new AIUnavailableError('AI_UNAVAILABLE');
  } finally {
    clearTimeout(timer);
    if (onAbort) controls.signal?.removeEventListener('abort', onAbort);
  }
}

export async function askClaude(systemPrompt: string, userMessage: string, maxTokens = 4096, userId?: string, controls: AIControls = {}): Promise<string> {
  return (await askClaudeWithHistoryResult(systemPrompt, [{ role: 'user', content: userMessage }], maxTokens, userId, controls)).text;
}

export async function askClaudeJSON<T>(systemPrompt: string, userMessage: string, maxTokens: number, validate: (value: unknown) => T, userId?: string, controls: AIControls = {}): Promise<T> {
  if (typeof validate !== 'function') throw new AIUnavailableError('AI_SCHEMA_REQUIRED');
  const text = await askClaude(`${systemPrompt}\nRéponds uniquement en JSON conforme au schéma, sans texte autour.`, userMessage, maxTokens, userId, controls);
  return parseModelJSON(text, validate);
}

export async function askClaudeWithHistory(systemPrompt: string, messages: Message[], maxTokens = 4096, userId?: string, controls: AIControls = {}): Promise<string> {
  return (await askClaudeWithHistoryResult(systemPrompt, messages, maxTokens, userId, controls)).text;
}

/** Canonical SMARANA has no streaming contract; no direct provider bypass. */
export function streamClaude(_systemPrompt: string, _userMessage: string, _maxTokens = 4096): ReadableStream<string> {
  throw new AIUnavailableError('AI_STREAM_UNAVAILABLE');
}
