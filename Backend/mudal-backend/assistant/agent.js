const llm = require('../llm');
const { TOOLS, ToolError, toolSpecs, ensureCategories, CONFIRM_AMOUNT } = require('./tools');
const { buildSystemPrompt } = require('./prompt');
const { sign } = require('./actionToken');
const { safeTz } = require('./dates');

const MAX_STEPS = 5;

const toolMessage = (call, payload, isError = false) => ({
  role: 'tool',
  toolCallId: call.id,
  name: call.name,
  content: JSON.stringify(payload),
  isError,
});

/**
 * Run one user turn through the model, executing tool calls as the logged-in user.
 * History from the client is text only; tool calls live and die inside this function.
 */
async function runAssistant({ user, history, timezone }) {
  await ensureCategories(user);
  const tz = safeTz(timezone || 'UTC');
  const now = new Date();
  const currency = user.currency || 'LKR';
  const ctx = { user, tz, now, currency };

  const system = buildSystemPrompt({ user, now, tz, currency, confirmAmount: CONFIRM_AMOUNT().toLocaleString('en-US') });
  const specs = toolSpecs();
  const convo = history.map((m) => ({ role: m.role, content: m.content }));

  const actions = [];
  const pending = [];
  const refresh = new Set();
  let reply = '';

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await llm.chat({ system, messages: convo, tools: specs });
    convo.push(res.assistantMessage);

    if (!res.toolCalls.length) {
      reply = res.text;
      if (!reply && res.truncated) reply = 'That answer got cut off. Could you try again, maybe a bit shorter?';
      break;
    }

    for (const call of res.toolCalls) {
      const tool = TOOLS[call.name];
      if (!tool) {
        convo.push(toolMessage(call, { error: `Unknown tool "${call.name}"` }, true));
        continue;
      }
      if (call.args?.__parseError) {
        convo.push(toolMessage(call, { error: 'Arguments were not valid JSON. Try again.' }, true));
        continue;
      }
      try {
        const gate = tool.confirm ? await tool.confirm(call.args || {}, ctx) : null;
        if (gate) {
          // Do NOT run it. Hand the user a signed card; they approve it via /assistant/confirm.
          pending.push({
            token: sign({ userId: user._id, tool: call.name, args: call.args || {} }),
            ...gate,
          });
          convo.push(toolMessage(call, { status: 'awaiting_user_confirmation' }));
          continue;
        }
        const out = await tool.run(call.args || {}, ctx);
        if (out.card) actions.push(out.card);
        (out.refresh || []).forEach((r) => refresh.add(r));
        convo.push(toolMessage(call, out.result));
      } catch (e) {
        if (e instanceof ToolError || e.name === 'ValidationError' || e.name === 'CastError') {
          convo.push(toolMessage(call, { error: e.message }, true));
        } else {
          console.error(`[assistant] tool ${call.name} failed:`, e);
          convo.push(toolMessage(call, { error: 'Unexpected server error while running this action.' }, true));
        }
      }
    }

    if (pending.length) {
      reply = pending.length === 1 ? 'Please confirm this action:' : 'Please confirm these actions:';
      break;
    }
  }

  if (!reply && !pending.length) {
    reply = actions.length ? 'Done!' : "Sorry, I couldn't complete that. Could you rephrase it?";
  }
  return { reply, actions, pendingActions: pending, refresh: [...refresh] };
}

// Execute an action the user approved on a confirmation card.
async function runConfirmed({ user, tool: name, args, timezone }) {
  await ensureCategories(user);
  const tool = TOOLS[name];
  if (!tool) throw new ToolError('Unknown action');
  const ctx = { user, tz: safeTz(timezone || 'UTC'), now: new Date(), currency: user.currency || 'LKR' };
  const out = await tool.run(args || {}, ctx);
  return {
    reply: out.message || 'Done!',
    actions: out.card ? [out.card] : [],
    pendingActions: [],
    refresh: out.refresh || [],
  };
}

module.exports = { runAssistant, runConfirmed };
