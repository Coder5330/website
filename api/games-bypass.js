import crypto from 'crypto';
import { getSb } from '../lib/server-supabase.js';

// Issues the cookie that lets admin/owner staff through game-gate middleware
// during scheduled hours. This is the only place that grants it, and it only
// does so after verifying the caller's Supabase session and role server-side
// — the middleware itself never trusts anything from the client, only this
// cookie's HMAC signature.

const SECRET = process.env.GAME_BYPASS_SECRET || '';
const TTL_MS = 12 * 60 * 60 * 1000; // 12h

function sign(payload) {
  const json = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(json).digest('hex');
  return `${json}.${sig}`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).end();
  if (!SECRET) return res.status(500).json({ error: 'GAME_BYPASS_SECRET not set' });

  const sb = getSb();
  if (!sb) return res.status(500).json({ error: 'supabase not configured' });

  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'not logged in' });

  const { data: { user }, error } = await sb.auth.getUser(token);
  if (error || !user) return res.status(401).json({ error: 'invalid session' });

  const { data: me } = await sb.from('users').select('role').eq('id', user.id).single();
  if (me?.role !== 'admin' && me?.role !== 'owner') {
    return res.status(403).json({ error: 'not staff' });
  }

  const exp = Date.now() + TTL_MS;
  const cookie = sign({ exp });
  res.setHeader(
    'Set-Cookie',
    `gb=${cookie}; Path=/; Max-Age=${Math.floor(TTL_MS / 1000)}; HttpOnly; Secure; SameSite=Lax`
  );
  return res.json({ ok: true, exp });
}
