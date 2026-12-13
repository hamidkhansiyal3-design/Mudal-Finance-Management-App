// Per-user, in-memory rate limit for the (paid) LLM endpoint.
// Note: state lives in this process. If you run several server instances, use Redis instead.
const perMinute = () => Number(process.env.ASSISTANT_RATE_LIMIT_PER_MIN) || 12;
const perDay = () => Number(process.env.ASSISTANT_RATE_LIMIT_PER_DAY) || 150;

const hits = new Map(); // userId -> { minute: number[], day: number[] }

setInterval(() => {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (const [k, v] of hits) {
    v.day = v.day.filter((t) => t > cutoff);
    if (!v.day.length) hits.delete(k);
  }
}, 10 * 60 * 1000).unref();

module.exports = (req, res, next) => {
  const key = String(req.user.id);
  const now = Date.now();
  const rec = hits.get(key) || { minute: [], day: [] };
  rec.minute = rec.minute.filter((t) => t > now - 60 * 1000);
  rec.day = rec.day.filter((t) => t > now - 24 * 3600 * 1000);

  if (rec.minute.length >= perMinute()) {
    return res.status(429).json({ code: 'rate_limited', message: 'You are sending messages too fast. Please wait a moment.' });
  }
  if (rec.day.length >= perDay()) {
    return res.status(429).json({ code: 'daily_limit', message: 'Daily assistant limit reached. Try again tomorrow.' });
  }
  rec.minute.push(now);
  rec.day.push(now);
  hits.set(key, rec);
  next();
};
