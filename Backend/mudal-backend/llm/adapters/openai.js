// OpenAI chat-completions format (OpenAI + most other vendors).
const { postJson, LLMError } = require('../http');

const genId = () => `call_${Math.random().toString(36).slice(2, 10)}`;

const toWire = (system, messages) => {
  const out = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: m.content || null };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.args || {}) },
        }));
      }
      out.push(msg);
    } else if (m.role === 'tool') {
      out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    }
  }
  return out;
};

async function chat({ config, system, messages, tools }) {
  const body = {
    model: config.model,
    messages: toWire(system, messages),
    [config.tokenParam]: config.maxTokens,
  };
  if (config.temperature !== undefined) body.temperature = config.temperature;
  if (tools?.length) {
    body.tools = tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
  }

  const headers = {};
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

  const json = await postJson(`${config.baseUrl}/chat/completions`, {
    headers,
    body,
    timeoutMs: config.timeoutMs,
    provider: config.provider,
  });

  const choice = json.choices?.[0];
  if (!choice?.message) throw new LLMError('Provider returned no message', { provider: config.provider });

  const msg = choice.message;
  const toolCalls = (msg.tool_calls || []).map((c) => {
    let args = {};
    try {
      args = c.function?.arguments ? JSON.parse(c.function.arguments) : {};
    } catch {
      args = { __parseError: true };
    }
    return { id: c.id || genId(), name: c.function?.name, args };
  });

  const text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map((p) => p.text || '').join('') : '';

  return {
    text: text.trim(),
    toolCalls,
    truncated: choice.finish_reason === 'length',
    assistantMessage: { role: 'assistant', content: text.trim(), toolCalls },
  };
}

module.exports = { chat };
