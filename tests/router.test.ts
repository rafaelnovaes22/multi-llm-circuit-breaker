import { describe, expect, it, vi } from 'vitest';
import {
  AllProvidersFailedError,
  CircuitBreaker,
  CircuitOpenError,
  MultiLLMRouter,
} from '../src/index.js';

describe('CircuitBreaker', () => {
  it('opens after failureThreshold and recovers via HALF_OPEN after cooldown', async () => {
    let now = 1_000;
    const cb = new CircuitBreaker('openai', {
      failureThreshold: 2,
      resetTimeoutMs: 5_000,
      now: () => now,
    });

    await expect(cb.execute(async () => { throw new Error('err 1'); })).rejects.toThrow();
    expect(cb.getSnapshot().state).toBe('CLOSED');

    await expect(cb.execute(async () => { throw new Error('err 2'); })).rejects.toThrow();
    expect(cb.getSnapshot().state).toBe('OPEN');

    await expect(cb.execute(async () => 'blocked')).rejects.toBeInstanceOf(CircuitOpenError);

    now += 5_000;
    expect(cb.getSnapshot().state).toBe('HALF_OPEN');

    const recovered = await cb.execute(async () => 'healthy');
    expect(recovered).toBe('healthy');
    expect(cb.getSnapshot().state).toBe('CLOSED');
  });
});

describe('MultiLLMRouter', () => {
  it('falls back to secondary provider and skips OPEN circuits', async () => {
    const onProviderError = vi.fn();
    const openai = {
      name: 'openai',
      model: 'gpt-4o-mini',
      invoke: vi.fn(async () => {
        throw new Error('503 Service Unavailable');
      }),
    };
    const anthropic = {
      name: 'anthropic',
      model: 'claude-3-5-haiku-latest',
      invoke: vi.fn(async (prompt: string) => `anthropic:${prompt}`),
    };

    const router = new MultiLLMRouter<string, string>([openai, anthropic], {
      circuitBreaker: { failureThreshold: 2, resetTimeoutMs: 60_000 },
      onProviderError,
    });

    const r1 = await router.invoke('hello');
    const r2 = await router.invoke('world');
    expect(r1.provider).toBe('anthropic');
    expect(r1.fallbackUsed).toBe(true);
    expect(r2.output).toBe('anthropic:world');
    expect(router.getHealth().openai.state).toBe('OPEN');
    expect(onProviderError).toHaveBeenCalledTimes(2);

    // Next call skips openai without invoking it
    const r3 = await router.invoke('fast');
    expect(openai.invoke).toHaveBeenCalledTimes(2);
    expect(r3.attempts[0].status).toBe('skipped_circuit_open');
  });

  it('triggers fallback on request timeout', async () => {
    const slow = {
      name: 'openai',
      invoke: vi.fn(
        () => new Promise<string>((resolve) => setTimeout(() => resolve('late'), 500)),
      ),
    };
    const fast = {
      name: 'groq',
      invoke: vi.fn(async () => 'fast'),
    };

    const router = new MultiLLMRouter([slow, fast], { timeoutMs: 25 });
    const res = await router.invoke('ping');

    expect(res.provider).toBe('groq');
    expect(res.output).toBe('fast');
    expect(res.attempts[0].error).toContain('timed out');
  });

  it('throws AllProvidersFailedError when every provider fails', async () => {
    const router = new MultiLLMRouter([
      { name: 'openai', invoke: async () => { throw new Error('down'); } },
      { name: 'groq', invoke: async () => { throw new Error('down'); } },
    ]);

    await expect(router.invoke('test')).rejects.toBeInstanceOf(AllProvidersFailedError);
  });
});
