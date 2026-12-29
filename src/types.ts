export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  /** Consecutive failures required before opening the circuit. Default: 3 */
  failureThreshold: number;
  /** Cooldown in milliseconds before OPEN transitions to HALF_OPEN. Default: 30_000 */
  resetTimeoutMs: number;
  /** Optional clock injection for deterministic testing. Default: Date.now */
  now?: () => number;
}

export interface CircuitBreakerSnapshot {
  state: CircuitState;
  failureCount: number;
  lastFailureTime: number | null;
  openedAt: number | null;
}

export interface LLMProvider<TInput, TOutput> {
  /** Unique provider name (e.g. "openai", "anthropic", "groq") */
  name: string;
  /** Model identifier for telemetry/health reporting */
  model?: string;
  /** Provider execution function; receives AbortSignal for timeout cancellation */
  invoke: (input: TInput, signal: AbortSignal) => Promise<TOutput>;
}

export interface ProviderAttempt {
  provider: string;
  model?: string;
  status: 'success' | 'failed' | 'skipped_circuit_open';
  latencyMs: number;
  error?: string;
}

export interface RouterResult<TOutput> {
  output: TOutput;
  provider: string;
  model?: string;
  latencyMs: number;
  fallbackUsed: boolean;
  attempts: ProviderAttempt[];
}

export interface MultiLLMRouterOptions {
  /** Per-provider request timeout in milliseconds. Default: 20_000 */
  timeoutMs?: number;
  /** Circuit breaker settings applied per provider */
  circuitBreaker?: Partial<CircuitBreakerOptions>;
  /** Optional callback fired on every failed attempt (for logging/metrics) */
  onProviderError?: (provider: string, error: Error) => void;
  /** Optional clock injection for deterministic testing */
  now?: () => number;
}
