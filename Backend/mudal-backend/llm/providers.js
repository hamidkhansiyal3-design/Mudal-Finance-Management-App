// Provider registry for the LLM gateway.
//
// Every provider is reached through one of three adapters:
//   openai    – the OpenAI "chat completions" wire format. Spoken by OpenAI itself and by
//               almost everyone else (OpenRouter, Groq, DeepSeek, Mistral, xAI, Together,
//               Fireworks, Cerebras, Ollama, LM Studio, vLLM, LiteLLM proxy, Azure, ...).
//   anthropic – Anthropic Messages API (Claude).
//   gemini    – Google Gemini generateContent API.
//
// To add another OpenAI-compatible vendor you only need a new line in PROVIDERS.

const PROVIDERS = {
  openai: { adapter: 'openai', baseUrl: 'https://api.openai.com/v1', tokenParam: 'max_completion_tokens' },
  anthropic: { adapter: 'anthropic', baseUrl: 'https://api.anthropic.com/v1' },
  gemini: { adapter: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
  openrouter: { adapter: 'openai', baseUrl: 'https://openrouter.ai/api/v1' },
  groq: { adapter: 'openai', baseUrl: 'https://api.groq.com/openai/v1' },
  deepseek: { adapter: 'openai', baseUrl: 'https://api.deepseek.com/v1' },
  mistral: { adapter: 'openai', baseUrl: 'https://api.mistral.ai/v1' },
  xai: { adapter: 'openai', baseUrl: 'https://api.x.ai/v1' },
  together: { adapter: 'openai', baseUrl: 'https://api.together.xyz/v1' },
  fireworks: { adapter: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1' },
  cerebras: { adapter: 'openai', baseUrl: 'https://api.cerebras.ai/v1' },
  ollama: { adapter: 'openai', baseUrl: 'http://localhost:11434/v1', keyOptional: true },
  // Any server that speaks the OpenAI format; LLM_BASE_URL is required.
  'openai-compatible': { adapter: 'openai', baseUrl: null, keyOptional: true },
};

const ALIASES = {
  chatgpt: 'openai',
  gpt: 'openai',
  google: 'gemini',
  claude: 'anthropic',
  grok: 'xai',
  custom: 'openai-compatible',
  lmstudio: 'openai-compatible',
  vllm: 'openai-compatible',
  litellm: 'openai-compatible',
};

const canonical = (name) => {
  const n = String(name || '').trim().toLowerCase();
  const resolved = ALIASES[n] || n;
  return PROVIDERS[resolved] ? resolved : null;
};

// Guess the provider from a bare model id such as "gpt-4o-mini" or "gemini-2.5-flash".
const detectFromModel = (model) => {
  const m = model.toLowerCase();
  if (/^(gpt-|chatgpt|o[1-9](-|$)|text-)/.test(m)) return 'openai';
  if (m.startsWith('claude')) return 'anthropic';
  if (m.startsWith('gemini')) return 'gemini';
  if (m.startsWith('deepseek')) return 'deepseek';
  if (/^(mistral|codestral|ministral|pixtral)/.test(m)) return 'mistral';
  if (m.startsWith('grok')) return 'xai';
  return null;
};

class LLMConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LLMConfigError';
  }
}

/**
 * Turn environment variables into a gateway config.
 *
 *   LLM_MODEL        required   e.g. gemini-2.5-flash | gpt-4o-mini | claude-haiku-5-5
 *                               Also accepts "provider/model" (groq/llama-3.3-70b-versatile).
 *   LLM_API_KEY      required   (except for ollama / local servers)
 *   LLM_PROVIDER     optional   only needed when it can't be guessed from the model name
 *   LLM_BASE_URL     optional   override the endpoint (proxy, Azure, self-hosted, ...)
 *   LLM_MAX_TOKENS   optional   default 4096 (reasoning models spend part of this on thinking)
 *   LLM_TEMPERATURE  optional   unset by default; some newer models reject custom values
 *   LLM_TIMEOUT_MS   optional   default 45000
 */
const resolveConfig = (env = process.env) => {
  let model = (env.LLM_MODEL || '').trim();
  const apiKey = (env.LLM_API_KEY || '').trim();
  const baseUrlOverride = (env.LLM_BASE_URL || '').trim().replace(/\/+$/, '');

  if (!model) throw new LLMConfigError('LLM_MODEL is not set in .env');

  let provider = (env.LLM_PROVIDER || '').trim() ? canonical(env.LLM_PROVIDER) : null;
  if ((env.LLM_PROVIDER || '').trim() && !provider) {
    throw new LLMConfigError(
      `Unknown LLM_PROVIDER "${env.LLM_PROVIDER}". Use one of: ${Object.keys(PROVIDERS).join(', ')}`
    );
  }

  // "provider/model" shorthand (only when LLM_PROVIDER isn't set explicitly)
  if (!provider) {
    const slash = model.indexOf('/');
    if (slash > 0) {
      const maybe = canonical(model.slice(0, slash));
      if (maybe) {
        provider = maybe;
        model = model.slice(slash + 1);
      }
    }
  }
  if (!provider) provider = detectFromModel(model);
  if (!provider && baseUrlOverride) provider = 'openai-compatible';
  if (!provider) {
    throw new LLMConfigError(
      `Can't tell which provider "${model}" belongs to. Set LLM_PROVIDER in .env ` +
        `(${Object.keys(PROVIDERS).join(', ')}) or use the "provider/model" form.`
    );
  }

  const def = PROVIDERS[provider];
  const baseUrl = baseUrlOverride || def.baseUrl;
  if (!baseUrl) throw new LLMConfigError('LLM_BASE_URL is required for the openai-compatible provider');
  if (!apiKey && !def.keyOptional) throw new LLMConfigError('LLM_API_KEY is not set in .env');

  const num = (v, fallback) => {
    const n = Number(v);
    return v !== undefined && v !== '' && Number.isFinite(n) ? n : fallback;
  };

  return {
    provider,
    adapter: def.adapter,
    model,
    apiKey,
    baseUrl,
    tokenParam: def.tokenParam || 'max_tokens',
    maxTokens: num(env.LLM_MAX_TOKENS, 4096),
    temperature: env.LLM_TEMPERATURE !== undefined && env.LLM_TEMPERATURE !== '' ? num(env.LLM_TEMPERATURE, undefined) : undefined,
    timeoutMs: num(env.LLM_TIMEOUT_MS, 45000),
  };
};

module.exports = { PROVIDERS, resolveConfig, LLMConfigError };
