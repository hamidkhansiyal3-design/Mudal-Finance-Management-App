// Google Gemini generateContent API.
const { postJson, LLMError } = require('../http');

const genId = () => `call_${Math.random().toString(36).slice(2, 10)}`;

// Gemini accepts only a subset of JSON-Schema.
const cleanSchema = (schema) => {
  if (Array.isArray(schema)) return schema.map(cleanSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (['additionalProperties', '$schema', 'default', 'examples'].includes(k)) continue;
    out[k] = k === 'properties' ? Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, cleanSchema(pv)])) : cleanSchema(v);
  }
  return out;
};

const toWire = (messages) => {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') {
      if (m.content) out.push({ role: 'user', parts: [{ text: m.content }] });
    } else if (m.role === 'assistant') {
      // Replay the exact parts we received: Gemini 3 needs its "thought signatures" back.
      if (m._raw?.length) {
        out.push({ role: 'model', parts: m._raw });
        continue;
      }
      const parts = [];
      if (m.content) parts.push({ text: m.content });
      for (const c of m.toolCalls || []) parts.push({ functionCall: { name: c.name, args: c.args || {} } });
      if (parts.length) out.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      let payload;
      try {
        payload = JSON.parse(m.content);
      } catch {
        payload = m.content;
      }
      const part = { functionResponse: { name: m.name, response: { result: payload } } };
      const last = out[out.length - 1];
      if (last && last.role === 'user' && last.parts.every((p) => p.functionResponse)) last.parts.push(part);
      else out.push({ role: 'user', parts: [part] });
    }
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
};

async function chat({ config, system, messages, tools }) {
  const body = {
    contents: toWire(messages),
    generationConfig: { maxOutputTokens: config.maxTokens },
  };
  if (config.temperature !== undefined) body.generationConfig.temperature = config.temperature;
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (tools?.length) {
    body.tools = [
      {
        functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: cleanSchema(t.parameters) })),
      },
    ];
  }

  const model = config.model.startsWith('models/') ? config.model : `models/${config.model}`;
  const json = await postJson(`${config.baseUrl}/${model}:generateContent`, {
    headers: { 'x-goog-api-key': config.apiKey },
    body,
    timeoutMs: config.timeoutMs,
    provider: config.provider,
  });

  if (json.promptFeedback?.blockReason) {
    throw new LLMError(`Gemini blocked the prompt (${json.promptFeedback.blockReason})`, { provider: config.provider });
  }
  const candidate = json.candidates?.[0];
  if (!candidate) throw new LLMError('Gemini returned no candidates', { provider: config.provider });

  const parts = candidate.content?.parts || [];
  const text = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
  const toolCalls = parts
    .filter((p) => p.functionCall)
    .map((p) => ({ id: p.functionCall.id || genId(), name: p.functionCall.name, args: p.functionCall.args || {} }));

  return {
    text,
    toolCalls,
    truncated: candidate.finishReason === 'MAX_TOKENS',
    assistantMessage: { role: 'assistant', content: text, toolCalls, _raw: parts.length ? parts : undefined },
  };
}

module.exports = { chat };
