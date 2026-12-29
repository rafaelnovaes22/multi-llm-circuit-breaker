import type {
  CircuitBreakerOptions,
  CircuitBreakerSnapshot,
  CircuitState,
} from './types.js';

export class CircuitOpenError extends Error {
  constructor(public readonly circuitName: string) {
    super(`Circuit breaker "${circuitName}" is OPEN`);
    this.name = 'CircuitOpenError';
  }
}

export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failureCount = 0;
  private lastFailureTime: number | null = null;
  private openedAt: number | null = null;
  private readonly now: () => number;

  constructor(
    public readonly name: string,
    private readonly options: CircuitBreakerOptions,
  ) {
    if (options.failureThreshold < 1) {
      throw new Error('failureThreshold must be >= 1');
    }
    if (options.resetTimeoutMs < 0) {
      throw new Error('resetTimeoutMs must be >= 0');
    }
    this.now = options.now ?? Date.now;
  }

  public canExecute(): boolean {
    if (this.state === 'CLOSED') {
      return true;
    }

    if (this.state === 'OPEN') {
      const elapsed = this.now() - (this.openedAt ?? 0);
      if (elapsed >= this.options.resetTimeoutMs) {
        this.state = 'HALF_OPEN';
        return true;
      }
      return false;
    }

    return true;
  }

  public recordSuccess(): void {
    this.failureCount = 0;
    this.openedAt = null;
    this.state = 'CLOSED';
  }

  public recordFailure(): void {
    this.failureCount += 1;
    this.lastFailureTime = this.now();

    if (
      this.state === 'HALF_OPEN' ||
      this.failureCount >= this.options.failureThreshold
    ) {
      this.state = 'OPEN';
      this.openedAt = this.now();
    }
  }

  public async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.canExecute()) {
      throw new CircuitOpenError(this.name);
    }

    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure();
      throw error;
    }
  }

  public reset(): void {
    this.state = 'CLOSED';
    this.failureCount = 0;
    this.lastFailureTime = null;
    this.openedAt = null;
  }

  public getSnapshot(): CircuitBreakerSnapshot {
    if (this.state === 'OPEN' && this.openedAt !== null) {
      if (this.now() - this.openedAt >= this.options.resetTimeoutMs) {
        this.state = 'HALF_OPEN';
      }
    }

    return {
      state: this.state,
      failureCount: this.failureCount,
      lastFailureTime: this.lastFailureTime,
      openedAt: this.openedAt,
    };
  }
}
