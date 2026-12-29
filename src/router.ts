import { CircuitBreaker } from './circuit-breaker.js';
import type {
  CircuitBreakerSnapshot,
  LLMProvider,
  MultiLLMRouterOptions,
  ProviderAttempt,
  RouterResult,
} from './types.js';

export class AllProvidersFailedError extends Error {
  constructor(public readonly attempts: ProviderAttempt[]) {
    const summary = attempts
      .map((a) => `${a.provider}(${a.status}${a.error ? `: ${a.error}` : ''})`)
      .join(', ');
    super(`All LLM providers failed: [${summary}]`);
    this.name = 'AllProvidersFailedError';
  }
}

async function withTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class MultiLLMRouter<TInput = string, TOutput = string> {
  private readonly breakers = new Map<string, CircuitBreaker>();
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly onProviderError?: (provider: string, error: Error) => void;

  constructor(
    private readonly providers: LLMProvider<TInput, TOutput>[],
    options: MultiLLMRouterOptions = {},
  ) {
    if (providers.length === 0) {
      throw new Error('MultiLLMRouter requires at least one provider');
    }

    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.now = options.now ?? Date.now;
    this.onProviderError = options.onProviderError;

    const failureThreshold = options.circuitBreaker?.failureThreshold ?? 3;
    const resetTimeoutMs = options.circuitBreaker?.resetTimeoutMs ?? 30_000;

    for (const provider of providers) {
      this.breakers.set(
        provider.name,
        new CircuitBreaker(provider.name, {
          failureThreshold,
          resetTimeoutMs,
          now: options.circuitBreaker?.now ?? this.now,
        }),
      );
    }
  }

  public async invoke(input: TInput): Promise<RouterResult<TOutput>> {
    const attempts: ProviderAttempt[] = [];
    const totalStart = this.now();

    for (let i = 0; i < this.providers.length; i += 1) {
      const provider = this.providers[i];
      const breaker = this.breakers.get(provider.name)!;

      if (!breaker.canExecute()) {
        attempts.push({
          provider: provider.name,
          model: provider.model,
          status: 'skipped_circuit_open',
          latencyMs: 0,
        });
        continue;
      }

      const attemptStart = this.now();
      try {
        const output = await withTimeout(
          (signal) => provider.invoke(input, signal),
          this.timeoutMs,
        );
        breaker.recordSuccess();

        attempts.push({
          provider: provider.name,
          model: provider.model,
          status: 'success',
          latencyMs: this.now() - attemptStart,
        });

        return {
          output,
          provider: provider.name,
          model: provider.model,
          latencyMs: this.now() - totalStart,
          fallbackUsed: i > 0,
          attempts,
        };
      } catch (err) {
        breaker.recordFailure();
        const error = err instanceof Error ? err : new Error(String(err));
        this.onProviderError?.(provider.name, error);

        attempts.push({
          provider: provider.name,
          model: provider.model,
          status: 'failed',
          latencyMs: this.now() - attemptStart,
          error: error.message,
        });
      }
    }

    throw new AllProvidersFailedError(attempts);
  }

  public getHealth(): Record<string, CircuitBreakerSnapshot & { model?: string }> {
    const health: Record<string, CircuitBreakerSnapshot & { model?: string }> = {};
    for (const provider of this.providers) {
      const breaker = this.breakers.get(provider.name)!;
      health[provider.name] = {
        model: provider.model,
        ...breaker.getSnapshot(),
      };
    }
    return health;
  }

  public resetAll(): void {
    for (const breaker of this.breakers.values()) {
      breaker.reset();
    }
  }
}
