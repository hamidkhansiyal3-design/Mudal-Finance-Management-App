// Tiny fetch wrapper with timeout, one retry on transient errors and readable errors.

class LLMError extends Error {
  constructor(message, { status, provider, code, detail } = {}) {
    super(message);
    this.name = 'LLMError';
    this.status = status;
    this.provider = provider;
    this.code = code || 'provider_error';
    this.detail = detail;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const extractMessage = (body) => {
  if (!body) return '';
  if (typeof body === 'string') return body.slice(0, 500);
  const m =
    body.error?.message ||
    body.error?.error?.message ||
    (typeof body.error === 'string' ? body.error : '') ||
    body.message ||
    '';
  return String(m).slice(0, 500);
};

async function postJson(url, { headers = {}, body, timeoutMs = 45000, provider = 'llm' }) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      let json;
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = null;
      }

      if (res.ok) {
        if (json === null) throw new LLMError('Provider returned a non-JSON response', { provider, status: res.status });
        return json;
      }

      const detail = extractMessage(json) || text.slice(0, 300) || res.statusText;
      const code =
        res.status === 401 || res.status === 403 ? 'provider_auth' : res.status === 429 ? 'provider_rate_limit' : 'provider_error';
      const err = new LLMError(`${provider} API error ${res.status}: ${detail}`, { status: res.status, provider, code, detail });
      // Retry once on rate limits / transient server errors
      if ([429, 500, 502, 503, 504].includes(res.status) && attempt === 0) {
        lastErr = err;
        await sleep(900);
        continue;
      }
      throw err;
    } catch (e) {
      if (e instanceof LLMError) throw e;
      const aborted = e.name === 'AbortError';
      const err = new LLMError(aborted ? `${provider} request timed out` : `${provider} request failed: ${e.message}`, {
        provider,
        code: aborted ? 'provider_timeout' : 'provider_unreachable',
      });
      if (attempt === 0 && !aborted) {
        lastErr = err;
        await sleep(600);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

module.exports = { postJson, LLMError };
