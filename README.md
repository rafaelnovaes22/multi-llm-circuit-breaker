# multi-llm-circuit-breaker

Zero-dependency TypeScript **Multi-LLM Router** with per-provider **Circuit Breakers (`CLOSED → OPEN → HALF_OPEN`)**, per-request timeouts (`AbortSignal`), and automatic provider fallback.

Works with **any** SDK or HTTP client: OpenAI SDK, Anthropic SDK, Groq, Vercel AI SDK, LangChain / LangGraph, or raw `fetch`.

---

## Why?

When your primary LLM provider returns `503`, hits rate limits, or hangs for 45 seconds, naive retry loops just burn latency and crash user requests.

`multi-llm-circuit-breaker` tracks consecutive failures per provider, opens the circuit to stop hammering a failing API, routes traffic immediately to your backup provider, and automatically probes recovery after a cooldown window.

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> OPEN: consecutive failures >= threshold
    OPEN --> HALF_OPEN: cooldown elapsed (resetTimeoutMs)
    HALF_OPEN --> CLOSED: probe succeeds
    HALF_OPEN --> OPEN: probe fails
```

---

## Installation

```bash
npm install multi-llm-circuit-breaker
```

## Quick Usage

```ts
import { MultiLLMRouter } from 'multi-llm-circuit-breaker';

const router = new MultiLLMRouter<string, string>(
  [
    {
      name: 'openai',
      model: 'gpt-4o-mini',
      invoke: async (prompt, signal) => callOpenAI(prompt, { signal }),
    },
    {
      name: 'anthropic',
      model: 'claude-3-5-haiku-latest',
      invoke: async (prompt, signal) => callAnthropic(prompt, { signal }),
    },
    {
      name: 'groq',
      model: 'llama-3.3-70b-versatile',
      invoke: async (prompt, signal) => callGroq(prompt, { signal }),
    },
  ],
  {
    timeoutMs: 15_000,
    circuitBreaker: {
      failureThreshold: 3,
      resetTimeoutMs: 30_000,
    },
    onProviderError: (provider, err) => {
      console.warn(`[LLM fallback] ${provider} failed: ${err.message}`);
    },
  },
);

const result = await router.invoke('Summarize this support ticket...');
console.log(result.output);       // Model output
console.log(result.provider);     // Provider that succeeded
console.log(result.fallbackUsed); // true if primary failed/skipped
console.log(router.getHealth());  // Live circuit breaker states for /health
```

---

## Running Tests

```bash
npm install
npm run typecheck
npm test
npm run build
```

---

## Looking for the Full Production AI Agent Stack?

If you need this circuit breaker already wired into a complete TypeScript production starter kit with **LangGraph JS**, **PostgreSQL + `pgvector` RAG**, **deterministic prompt-injection guardrails**, **Adversarial + LLM-as-a-Judge Evals in CI**, and a **Hono HTTP API**, check out **[langgraph-prod-kit](https://go.hotmart.com/N109278831Y)**.

---

## License

MIT
