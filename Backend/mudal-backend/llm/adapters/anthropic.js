// Anthropic Messages API (Claude).
const { postJson, LLMError } = require('../http');

const toWire = (messages) => {
  const out = [];
  const push = (role, blocks) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: [...blocks] });
  };

  for (const m of messages) {
    if (m.role === 'user') {
      if (m.content) push('user', [{ type: 'text', text: m.content }]);
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const c of m.toolCalls || []) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args || {} });
      push('assistant', blocks);
    } else if (m.role === 'tool') {
      push('user', [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content, ...(m.isError ? { is_error: true } : {}) }]);
    }
  }
  // The API needs the conversation to start with a user turn
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
};

async function chat({ config, system, messages, tools }) {
  const body = {
    model: config.model,
    max_tokens: config.maxTokens,
    messages: toWire(messages),
  };
  if (system) body.system = system;
  if (config.temperature !== undefined) body.temperature = config.temperature;
  if (tools?.length) {
    body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  }

  const json = await postJson(`${config.baseUrl}/messages`, {
    headers: { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' },
    body,
    timeoutMs: config.timeoutMs,
    provider: config.provider,
  });

  if (!Array.isArray(json.content)) throw new LLMError('Provider returned no content', { provider: config.provider });

  const text = json.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  const toolCalls = json.content
    .filter((b) => b.type === 'tool_use')
    .map((b) => ({ id: b.id, name: b.name, args: b.input || {} }));

  return {
    text,
    toolCalls,
    truncated: json.stop_reason === 'max_tokens',
    assistantMessage: { role: 'assistant', content: text, toolCalls },
  };
}

module.exports = { chat };
