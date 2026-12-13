// Signed, short-lived, single-use tokens for actions that need the user's explicit OK.
// The server never trusts the client to say WHAT to run – only that the user approved the
// exact action the server itself proposed.
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const PURPOSE = 'assistant-action';
const secret = () => `${process.env.JWT_SECRET}::${PURPOSE}`; // distinct from login tokens
const used = new Map(); // jti -> expiry (ms)

const sweep = () => {
  const now = Date.now();
  for (const [k, exp] of used) if (exp < now) used.delete(k);
};

const sign = ({ userId, tool, args }) =>
  jwt.sign({ purpose: PURPOSE, uid: String(userId), tool, args, jti: crypto.randomUUID() }, secret(), { expiresIn: '10m' });

// Verifies signature/expiry/owner and marks it used. Throws on any problem.
const consume = (token, userId) => {
  let p;
  try {
    p = jwt.verify(token, secret());
  } catch {
    const e = new Error('This confirmation has expired. Please ask again.');
    e.status = 400;
    throw e;
  }
  if (p.purpose !== PURPOSE || p.uid !== String(userId)) {
    const e = new Error('Not authorized to confirm this action.');
    e.status = 403;
    throw e;
  }
  sweep();
  if (used.has(p.jti)) {
    const e = new Error('This action was already confirmed.');
    e.status = 409;
    throw e;
  }
  used.set(p.jti, p.exp * 1000);
  return p;
};

module.exports = { sign, consume };
