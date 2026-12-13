import { create } from 'zustand';
import client from '../api/client';
import useTransactionStore from './transactionStore';
import useBudgetStore from './budgetStore';
import useGoalStore from './goalStore';
import useRecurringStore from './recurringStore';

const timezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

let counter = 0;
const nextId = () => `m_${Date.now()}_${counter++}`;

// Re-fetch whatever the assistant just changed so every screen is up to date.
const refreshStores = (names = []) => {
  const jobs = {
    transactions: () => useTransactionStore.getState().fetchTransactions(),
    budgets: () => useBudgetStore.getState().fetchBudgets(),
    goals: () => useGoalStore.getState().fetchGoals(),
    recurring: () => useRecurringStore.getState().fetchRecurring(),
  };
  names.forEach((n) => jobs[n]?.());
};

const friendlyError = (err) => {
  const data = err.response?.data;
  if (data?.message) return data.message;
  if (err.code === 'ECONNABORTED') return 'The assistant took too long to answer. Please try again.';
  if (!err.response) return 'Could not reach the server. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
};

const useAssistantStore = create((set, get) => ({
  isOpen: false,
  fabHidden: false,
  isSending: false,
  messages: [],

  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
  setFabHidden: (fabHidden) => set({ fabHidden }),
  reset: () => set({ messages: [], isSending: false, isOpen: false }),
  clearChat: () => set({ messages: [], isSending: false }),

  sendMessage: async (rawText) => {
    const text = (rawText || '').trim();
    if (!text || get().isSending) return;

    const userMsg = { id: nextId(), role: 'user', text };
    set((s) => ({ messages: [...s.messages, userMsg], isSending: true }));

    // The server only needs plain text turns for context (it keeps tool calls to itself).
    const history = get()
      .messages.filter((m) => !m.isError && m.text)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.text }));

    try {
      const { data } = await client.post('/assistant/chat', { messages: history, timezone: timezone() }, { timeout: 60000 });
      const assistantMsg = {
        id: nextId(),
        role: 'assistant',
        text: data.reply || '',
        actions: data.actions || [],
        pending: (data.pendingActions || []).map((p) => ({ ...p, status: 'pending' })),
      };
      set((s) => ({ messages: [...s.messages, assistantMsg], isSending: false }));
      refreshStores(data.refresh);
    } catch (err) {
      set((s) => ({
        messages: [...s.messages, { id: nextId(), role: 'assistant', text: friendlyError(err), isError: true }],
        isSending: false,
      }));
    }
  },

  // User tapped Yes/No on a confirmation card.
  resolvePending: async (messageId, token, approve) => {
    const patch = (status, extra = {}) =>
      set((s) => ({
        messages: s.messages.map((m) =>
          m.id === messageId ? { ...m, pending: m.pending.map((p) => (p.token === token ? { ...p, status, ...extra } : p)) } : m
        ),
      }));

    if (!approve) return patch('cancelled');
    patch('loading');
    try {
      const { data } = await client.post('/assistant/confirm', { token, timezone: timezone() }, { timeout: 30000 });
      patch('done');
      set((s) => ({
        messages: [...s.messages, { id: nextId(), role: 'assistant', text: data.reply || 'Done!', actions: data.actions || [] }],
      }));
      refreshStores(data.refresh);
    } catch (err) {
      patch('error', { error: friendlyError(err) });
    }
  },
}));

export default useAssistantStore;
