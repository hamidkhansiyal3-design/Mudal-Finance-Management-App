// LLM gateway: one function, any model.
//
//   const { chat } = require('./llm');
//   const reply = await chat({ system, messages, tools });
//
// Which model/provider is used is decided ONLY by environment variables (see providers.js),
// so switching from Gemini to GPT to Claude is a .env edit + restart, no code changes.
//
// Neutral message format used everywhere in the backend:
//   { role: 'user',      content }
//   { role: 'assistant', content, toolCalls: [{ id, name, args }] }
//   { role: 'tool',      toolCallId, name, content /* JSON string */, isError? }
// Tools are { name, description, parameters /* JSON schema */ }.

const { resolveConfig, LLMConfigError } = require('./providers');
const { LLMError } = require('./http');

const adapters = {
  openai: require('./adapters/openai'),
  anthropic: require('./adapters/anthropic'),
  gemini: require('./adapters/gemini'),
};

const getConfig = () => resolveConfig(process.env);

async function chat({ system, messages, tools }) {
  const config = getConfig();
  return adapters[config.adapter].chat({ config, system, messages, tools });
}

// Safe-to-log description of the active configuration (never includes the key).
const describe = () => {
  try {
    const c = getConfig();
    const key = c.apiKey ? `${c.apiKey.slice(0, 4)}…(${c.apiKey.length} chars)` : 'none';
    return `provider=${c.provider} model=${c.model} base=${c.baseUrl} key=${key}`;
  } catch (e) {
    return `NOT CONFIGURED – ${e.message}`;
  }
};

module.exports = { chat, getConfig, describe, LLMError, LLMConfigError };
