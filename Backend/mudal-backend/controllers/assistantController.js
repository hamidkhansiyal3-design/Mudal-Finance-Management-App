const { runAssistant, runConfirmed } = require('../assistant/agent');
const { consume } = require('../assistant/actionToken');
const { ToolError } = require('../assistant/tools');
const { LLMError, LLMConfigError } = require('../llm');

const MAX_HISTORY = 12;
const MAX_CHARS = 2000;

const cleanHistory = (raw) => {
  if (!Array.isArray(raw)) return [];
  let msgs = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_CHARS) }))
    .slice(-MAX_HISTORY);
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  return msgs;
};

const llmFailure = (res, e) => {
  if (e instanceof LLMConfigError) {
    console.error('[assistant] not configured:', e.message);
    return res.status(503).json({ code: 'not_configured', message: 'The AI assistant is not configured on the server yet.' });
  }
  if (e instanceof LLMError) {
    console.error('[assistant] provider error:', e.message);
    const map = {
      provider_auth: [502, 'The AI provider rejected the server\'s API key.'],
      provider_rate_limit: [503, 'The AI provider is busy right now. Please try again in a moment.'],
      provider_timeout: [504, 'The AI took too long to answer. Please try again.'],
    };
    const [status, message] = map[e.code] || [502, 'The AI service had a problem. Please try again.'];
    return res.status(status).json({ code: e.code, message });
  }
  console.error('[assistant] error:', e);
  return res.status(500).json({ code: 'server_error', message: 'Something went wrong with the assistant.' });
};

// POST /api/assistant/chat   { messages: [{role, content}], timezone }
exports.chat = async (req, res) => {
  const history = cleanHistory(req.body?.messages);
  if (!history.length || history[history.length - 1].role !== 'user') {
    return res.status(400).json({ code: 'bad_request', message: 'Send at least one user message.' });
  }
  try {
    const out = await runAssistant({ user: req.user, history, timezone: req.body?.timezone });
    res.json(out);
  } catch (e) {
    llmFailure(res, e);
  }
};

// POST /api/assistant/confirm   { token, timezone }
exports.confirm = async (req, res) => {
  try {
    if (!req.body?.token || typeof req.body.token !== 'string') {
      return res.status(400).json({ code: 'bad_request', message: 'Missing confirmation token.' });
    }
    const payload = consume(req.body.token, req.user.id);
    const out = await runConfirmed({ user: req.user, tool: payload.tool, args: payload.args, timezone: req.body?.timezone });
    res.json(out);
  } catch (e) {
    if (e instanceof ToolError || e.name === 'ValidationError') return res.status(400).json({ code: 'action_failed', message: e.message });
    if (e.status) return res.status(e.status).json({ code: 'confirm_failed', message: e.message });
    console.error('[assistant] confirm failed:', e);
    res.status(500).json({ code: 'server_error', message: 'Could not complete that action.' });
  }
};
