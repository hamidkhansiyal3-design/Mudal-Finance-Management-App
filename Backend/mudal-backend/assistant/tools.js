// Tools the model can call. Every tool:
//   * runs as ctx.user (the logged-in user) – the model can never choose a user id
//   * validates every argument on the server (models get things wrong)
//   * may require explicit user confirmation via `confirm()` (deletes, large amounts)

const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const Budget = require('../models/Budget');
const Goal = require('../models/Goal');
const Recurring = require('../models/Recurring');
const User = require('../models/User');
const presetCategories = require('./presetCategories');
const { parseYMD, dateForDay, periodRange, ymd, partsIn, PERIODS } = require('./dates');

class ToolError extends Error {}

const CONFIRM_AMOUNT = () => {
  const n = Number(process.env.ASSISTANT_CONFIRM_AMOUNT);
  return Number.isFinite(n) && n > 0 ? n : 50000;
};

// ─── validation helpers ──────────────────────────────────────────────────────
const str = (v, name, { max = 100, required = true } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ToolError(`"${name}" is required`);
    return '';
  }
  const s = String(v).trim().replace(/\s+/g, ' ');
  if (!s && required) throw new ToolError(`"${name}" is required`);
  if (s.length > max) throw new ToolError(`"${name}" is too long (max ${max} characters)`);
  return s;
};

const amountOf = (v, name = 'amount') => {
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new ToolError(`"${name}" must be a positive number`);
  if (n > 1e10) throw new ToolError(`"${name}" is unrealistically large`);
  return Math.round(n * 100) / 100;
};

const intIn = (v, name, min, max) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new ToolError(`"${name}" must be a whole number between ${min} and ${max}`);
  return n;
};

const oneOf = (v, name, list, fallback) => {
  if (v === undefined || v === null || v === '') {
    if (fallback !== undefined) return fallback;
    throw new ToolError(`"${name}" is required`);
  }
  const s = String(v).toLowerCase().trim();
  if (!list.includes(s)) throw new ToolError(`"${name}" must be one of: ${list.join(', ')}`);
  return s;
};

const money = (n, currency) => `${currency} ${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const norm = (s) => String(s || '').trim().toLowerCase();
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const catPayload = (c) => ({ _id: String(c._id), name: c.name, icon: c.icon || 'other', color: c.color || '#A0A0A0' });

// ─── categories ──────────────────────────────────────────────────────────────
async function ensureCategories(user) {
  if (user.categories && user.categories.length) return user;
  const updated = await User.findByIdAndUpdate(user._id, { categories: presetCategories }, { new: true });
  user.categories = updated.categories;
  return user;
}

function findCategory(user, name, type) {
  const n = norm(name);
  if (!n) return null;
  const pool = (user.categories || []).filter((c) => !type || c.type === type);
  const exact = pool.find((c) => norm(c.name) === n);
  if (exact) return exact;
  if (n.length < 3) return null;
  return pool.find((c) => norm(c.name).includes(n) || (norm(c.name).length >= 3 && n.includes(norm(c.name)))) || null;
}

const requireCategory = (user, name, type) => {
  const c = findCategory(user, name, type);
  if (!c) {
    const valid = (user.categories || []).filter((x) => x.type === type).map((x) => x.name);
    throw new ToolError(`No ${type} category matches "${name}". Valid ${type} categories: ${valid.join(', ')}. Pick the closest one, or ask the user.`);
  }
  return c;
};

// ─── data helpers ────────────────────────────────────────────────────────────
// Same month window the app's budget controller uses, so numbers agree with the Budgets screen.
async function spentForBudget(userId, categoryId, month, year) {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0, 23, 59, 59);
  const r = await Transaction.aggregate([
    { $match: { user: userId, 'category._id': String(categoryId), type: 'expense', date: { $gte: start, $lte: end } } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return r.length ? r[0].total : 0;
}

const txView = (t, tz) => ({
  id: String(t._id),
  title: t.title,
  amount: t.amount,
  type: t.type,
  category: t.category?.name || '',
  date: ymd(new Date(t.date), tz),
});

// ─── tool definitions ────────────────────────────────────────────────────────
const TOOLS = {
  add_transaction: {
    description:
      'Record an expense or income the user already made (e.g. "I spent 1200 on lunch"). Use today\'s date unless the user says otherwise.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short description, e.g. "Lunch"' },
        amount: { type: 'number', description: 'Positive amount in the user\'s currency' },
        type: { type: 'string', enum: ['expense', 'income'], description: 'Defaults to expense' },
        category: { type: 'string', description: 'One of the user\'s category names' },
        date: { type: 'string', description: 'YYYY-MM-DD. Omit for today' },
        notes: { type: 'string' },
      },
      required: ['title', 'amount', 'category'],
    },
    async confirm(args, ctx) {
      const amount = amountOf(args.amount);
      if (amount < CONFIRM_AMOUNT()) return null;
      const type = oneOf(args.type, 'type', ['expense', 'income'], 'expense');
      return {
        title: `Confirm large ${type}`,
        body: `Add ${type} "${str(args.title, 'title')}" of ${money(amount, ctx.currency)} (${str(args.category, 'category')})?`,
        confirmLabel: 'Add it',
        destructive: false,
      };
    },
    async run(args, ctx) {
      const title = str(args.title, 'title');
      const amount = amountOf(args.amount);
      const type = oneOf(args.type, 'type', ['expense', 'income'], 'expense');
      const category = requireCategory(ctx.user, args.category, type);
      const notes = str(args.notes, 'notes', { max: 300, required: false });
      let date = ctx.now;
      if (args.date) {
        date = dateForDay(args.date, ctx.now, ctx.tz);
        if (!date) throw new ToolError('"date" must be a real date in YYYY-MM-DD format');
        if (date.getTime() > ctx.now.getTime() + 36 * 3600 * 1000) throw new ToolError('That date is in the future');
      }

      const tx = await Transaction.create({ title, amount, type, category: catPayload(category), date, notes, user: ctx.user._id });

      const result = { id: String(tx._id), title, amount, type, category: category.name, date: ymd(date, ctx.tz), currency: ctx.currency };
      if (type === 'expense') {
        const p = partsIn(ctx.now, ctx.tz);
        const budget = await Budget.findOne({ user: ctx.user._id, 'category._id': String(category._id), month: p.m, year: p.y });
        if (budget) {
          const spent = await spentForBudget(ctx.user._id, category._id, p.m, p.y);
          result.budget = { category: category.name, limit: budget.limit, spent, remaining: budget.limit - spent, overBudget: spent > budget.limit };
        }
      }
      return {
        result,
        card: { kind: type === 'income' ? 'income' : 'expense', title, subtitle: `${category.name} · ${money(amount, ctx.currency)}` },
        message: `Added ${type} "${title}" (${money(amount, ctx.currency)}) under ${category.name}.`,
        refresh: ['transactions', 'budgets'],
      };
    },
  },

  create_budget: {
    description:
      'Set a monthly spending budget for an expense category. If a budget already exists for that category and month, its limit is updated. Defaults to the current month.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Expense category name' },
        limit: { type: 'number', description: 'Monthly limit' },
        month: { type: 'integer', description: '1-12, defaults to current month' },
        year: { type: 'integer', description: 'Defaults to current year' },
      },
      required: ['category', 'limit'],
    },
    async run(args, ctx) {
      const limit = amountOf(args.limit, 'limit');
      const category = requireCategory(ctx.user, args.category, 'expense');
      const p = partsIn(ctx.now, ctx.tz);
      const month = args.month ? intIn(args.month, 'month', 1, 12) : p.m;
      const year = args.year ? intIn(args.year, 'year', 2000, 2100) : p.y;
      const spent = await spentForBudget(ctx.user._id, category._id, month, year);

      let budget = await Budget.findOne({ user: ctx.user._id, 'category._id': String(category._id), month, year });
      const updated = !!budget;
      if (budget) {
        budget.limit = limit;
        budget.spent = spent;
        await budget.save();
      } else {
        budget = await Budget.create({ category: catPayload(category), limit, spent, month, year, user: ctx.user._id });
      }
      return {
        result: { id: String(budget._id), category: category.name, limit, spent, month, year, updatedExisting: updated, currency: ctx.currency },
        card: { kind: 'budget', title: `${category.name} budget`, subtitle: `${money(limit, ctx.currency)} for ${month}/${year}` },
        message: `${updated ? 'Updated' : 'Created'} the ${category.name} budget: ${money(limit, ctx.currency)} for ${month}/${year}.`,
        refresh: ['budgets'],
      };
    },
  },

  create_goal: {
    description: 'Create a savings goal with a target amount to save over a number of months (e.g. "save 200000 for a laptop in 8 months").',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What the user is saving for' },
        targetAmount: { type: 'number' },
        months: { type: 'integer', description: 'Duration in months' },
      },
      required: ['title', 'targetAmount', 'months'],
    },
    async run(args, ctx) {
      const title = str(args.title, 'title', { max: 80 });
      const targetAmount = amountOf(args.targetAmount, 'targetAmount');
      const months = intIn(args.months, 'months', 1, 600);
      const goal = await Goal.create({ title, targetAmount, durationMonths: months, user: ctx.user._id });
      return {
        result: { id: String(goal._id), title, targetAmount, months, monthlyContribution: goal.monthlyDeduction, currency: ctx.currency },
        card: { kind: 'goal', title, subtitle: `${money(targetAmount, ctx.currency)} in ${months} mo · ${money(goal.monthlyDeduction, ctx.currency)}/mo` },
        message: `Created goal "${title}": ${money(targetAmount, ctx.currency)} over ${months} months (${money(goal.monthlyDeduction, ctx.currency)} per month).`,
        refresh: ['goals'],
      };
    },
  },

  create_recurring: {
    description:
      'Create a recurring payment or income (subscription, rent, salary...). The first automatic charge happens one period after the start date, because the start date itself counts as already paid.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'e.g. "Netflix"' },
        amount: { type: 'number' },
        frequency: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'], description: 'Defaults to monthly' },
        type: { type: 'string', enum: ['expense', 'income'], description: 'Defaults to expense' },
        category: { type: 'string', description: 'A category name; best-effort match' },
        startDate: { type: 'string', description: 'YYYY-MM-DD. Omit for today' },
      },
      required: ['title', 'amount'],
    },
    async confirm(args, ctx) {
      const amount = amountOf(args.amount);
      if (amount < CONFIRM_AMOUNT()) return null;
      const freq = oneOf(args.frequency, 'frequency', ['daily', 'weekly', 'monthly', 'yearly'], 'monthly');
      return {
        title: 'Confirm large recurring amount',
        body: `Create ${freq} recurring "${str(args.title, 'title')}" of ${money(amount, ctx.currency)}?`,
        confirmLabel: 'Create it',
        destructive: false,
      };
    },
    async run(args, ctx) {
      const title = str(args.title, 'title');
      const amount = amountOf(args.amount);
      const frequency = oneOf(args.frequency, 'frequency', ['daily', 'weekly', 'monthly', 'yearly'], 'monthly');
      const type = oneOf(args.type, 'type', ['expense', 'income'], 'expense');
      let startDate = ctx.now;
      if (args.startDate) {
        startDate = dateForDay(args.startDate, ctx.now, ctx.tz);
        if (!startDate) throw new ToolError('"startDate" must be a real date in YYYY-MM-DD format');
      }
      // Recurring items may use free-form categories (the app allows that), so fall back gracefully.
      const found = args.category ? findCategory(ctx.user, args.category, type) : null;
      const category = found
        ? catPayload(found)
        : { _id: null, name: str(args.category, 'category', { max: 40, required: false }) || (type === 'income' ? 'Other' : 'Subscriptions'), icon: 'other', color: '#A0A0A0' };

      const item = await Recurring.create({ title, amount, type, frequency, category, startDate, user: ctx.user._id });
      return {
        result: { id: String(item._id), title, amount, type, frequency, category: category.name, nextDueDate: ymd(item.nextDueDate, ctx.tz), currency: ctx.currency },
        card: { kind: 'recurring', title, subtitle: `${money(amount, ctx.currency)} · ${frequency} · next ${ymd(item.nextDueDate, ctx.tz)}` },
        message: `Set up recurring ${type} "${title}": ${money(amount, ctx.currency)} ${frequency}, next on ${ymd(item.nextDueDate, ctx.tz)}.`,
        refresh: ['recurring'],
      };
    },
  },

  get_spending_summary: {
    description:
      'Read-only. Totals of the user\'s expenses and/or income for a period, optionally for one category, with a per-category breakdown. Use for "how much did I spend on X last month?".',
    parameters: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: PERIODS, description: 'Defaults to this_month' },
        category: { type: 'string', description: 'Optional category name' },
        type: { type: 'string', enum: ['expense', 'income', 'both'], description: 'Defaults to expense' },
        from: { type: 'string', description: 'Optional custom start YYYY-MM-DD (overrides period; use with "to")' },
        to: { type: 'string', description: 'Optional custom end YYYY-MM-DD, inclusive' },
      },
    },
    async run(args, ctx) {
      const type = oneOf(args.type, 'type', ['expense', 'income', 'both'], 'expense');
      let range;
      if (args.from || args.to) {
        const f = parseYMD(args.from);
        const t = parseYMD(args.to || args.from);
        if (!f || !t) throw new ToolError('"from"/"to" must be YYYY-MM-DD');
        const { zonedMidnight } = require('./dates');
        range = { start: zonedMidnight(f.y, f.m, f.d, ctx.tz), end: zonedMidnight(t.y, t.m, t.d + 1, ctx.tz), label: `${args.from} to ${args.to || args.from}` };
      } else {
        range = periodRange(oneOf(args.period, 'period', PERIODS, 'this_month'), ctx.now, ctx.tz);
      }

      const match = { user: ctx.user._id, date: { $lt: range.end } };
      if (range.start) match.date.$gte = range.start;
      if (type !== 'both') match.type = type;
      let categoryName = null;
      if (args.category) {
        const c = findCategory(ctx.user, args.category, type === 'both' ? undefined : type);
        categoryName = c ? c.name : str(args.category, 'category', { max: 40 });
        match['category.name'] = { $regex: `^${escapeRegex(categoryName)}$`, $options: 'i' };
      }

      const rows = await Transaction.aggregate([
        { $match: match },
        { $group: { _id: { type: '$type', name: '$category.name' }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { total: -1 } },
      ]);

      const totals = { expense: 0, income: 0 };
      let count = 0;
      const byCategory = [];
      for (const r of rows) {
        totals[r._id.type] += r.total;
        count += r.count;
        byCategory.push({ type: r._id.type, category: r._id.name || 'Uncategorized', total: Math.round(r.total * 100) / 100, count: r.count });
      }
      const result = { period: range.label, currency: ctx.currency, transactionCount: count, byCategory: byCategory.slice(0, 10) };
      if (categoryName) result.category = categoryName;
      if (type !== 'income') result.totalExpense = Math.round(totals.expense * 100) / 100;
      if (type !== 'expense') result.totalIncome = Math.round(totals.income * 100) / 100;
      if (type === 'both') result.net = Math.round((totals.income - totals.expense) * 100) / 100;
      return { result };
    },
  },

  list_transactions: {
    description:
      'Read-only. List the user\'s most recent transactions (newest first) with their ids. Call this before delete_transaction to find the right id (e.g. for "delete my last transaction").',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: '1-20, default 5' },
        type: { type: 'string', enum: ['expense', 'income'] },
        category: { type: 'string' },
        search: { type: 'string', description: 'Match in the title' },
      },
    },
    async run(args, ctx) {
      const limit = args.limit ? intIn(args.limit, 'limit', 1, 20) : 5;
      const q = { user: ctx.user._id };
      if (args.type) q.type = oneOf(args.type, 'type', ['expense', 'income']);
      if (args.category) {
        const c = findCategory(ctx.user, args.category, q.type);
        q['category.name'] = { $regex: `^${escapeRegex(c ? c.name : String(args.category).trim())}$`, $options: 'i' };
      }
      if (args.search) q.title = { $regex: escapeRegex(str(args.search, 'search', { max: 60 })), $options: 'i' };
      const items = await Transaction.find(q).sort({ date: -1, createdAt: -1 }).limit(limit);
      return { result: { currency: ctx.currency, transactions: items.map((t) => txView(t, ctx.tz)) } };
    },
  },

  delete_transaction: {
    description:
      'Delete one transaction by id (get the id from list_transactions). The user is always asked to confirm before it happens, so never tell them it is deleted until you receive a success result.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Transaction id from list_transactions' } },
      required: ['id'],
    },
    async confirm(args, ctx) {
      const tx = await findOwnedTransaction(args.id, ctx);
      return {
        title: 'Delete this transaction?',
        body: `"${tx.title}" · ${money(tx.amount, ctx.currency)} · ${tx.category?.name || 'No category'} · ${ymd(new Date(tx.date), ctx.tz)}`,
        confirmLabel: 'Delete',
        destructive: true,
      };
    },
    async run(args, ctx) {
      const tx = await findOwnedTransaction(args.id, ctx);
      await Transaction.deleteOne({ _id: tx._id, user: ctx.user._id });
      return {
        result: { deleted: true, id: String(tx._id), title: tx.title, amount: tx.amount },
        card: { kind: 'deleted', title: `Deleted "${tx.title}"`, subtitle: money(tx.amount, ctx.currency) },
        message: `Deleted "${tx.title}" (${money(tx.amount, ctx.currency)}).`,
        refresh: ['transactions', 'budgets'],
      };
    },
  },
};

async function findOwnedTransaction(id, ctx) {
  if (!mongoose.isValidObjectId(id)) throw new ToolError('Invalid transaction id. Call list_transactions to get a valid id.');
  const tx = await Transaction.findOne({ _id: id, user: ctx.user._id }); // always scoped to the logged-in user
  if (!tx) throw new ToolError('Transaction not found.');
  return tx;
}

const toolSpecs = () => Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, parameters: t.parameters }));

module.exports = { TOOLS, ToolError, toolSpecs, ensureCategories, CONFIRM_AMOUNT };
