import { deriveFlag, cors, needSecret, needPid } from './_lib.js';

// PWN 1 — business-logic flaw (negative quantity).
//
// The shop totals up cost = price * qty and refuses to sell past your
// balance, but never checks that qty is positive. Buying a negative number
// of something credits you, which funds the item you actually want.
//
// Not a buffer overflow — stateless serverless has no process to corrupt —
// but it is the same skill: find the assumption the code forgot to check.
//
// POST { cart: [{ item, qty }, …] }

const PRICES = { sticker: 5, mug: 15, hoodie: 40, exploit: 9999 };
const START_BALANCE = 100;

export default function handler(req, res) {
  if (cors(req, res, 'POST, GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  if (req.method === 'GET') {
    return res.json({ balance: START_BALANCE, prices: PRICES, usage: 'POST {"cart":[{"item":"mug","qty":1}]}' });
  }

  const cart = (req.body && req.body.cart) || [];
  if (!Array.isArray(cart) || !cart.length) return res.status(400).json({ error: 'empty cart' });

  let total = 0;
  const bought = {};
  for (const line of cart) {
    const price = PRICES[line.item];
    if (price === undefined) return res.status(400).json({ error: `unknown item: ${line.item}` });
    const qty = Number(line.qty);
    if (!Number.isFinite(qty)) return res.status(400).json({ error: 'bad qty' });
    // Missing: if (qty <= 0) reject
    total += price * qty;
    bought[line.item] = (bought[line.item] || 0) + qty;
  }

  if (total > START_BALANCE) {
    return res.status(402).json({ error: 'insufficient funds', total, balance: START_BALANCE });
  }

  if ((bought.exploit || 0) >= 1) {
    return res.json({ total, remaining: START_BALANCE - total, flag: deriveFlag(pid, 'pwn1') });
  }

  return res.json({ total, remaining: START_BALANCE - total, bought });
}
