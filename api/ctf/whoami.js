import { createClient } from '@supabase/supabase-js';
import { playerId, cors, needSecret } from './_lib.js';

// Exchanges a Supabase session for the player's CTF id. The CTF page calls
// this once and shows the pid; every challenge is then scoped to it.

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

export default async function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;

  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'not logged in' });

  const { data: { user }, error } = await sb.auth.getUser(token);
  if (error || !user) return res.status(401).json({ error: 'invalid session' });

  return res.json({ pid: playerId(user.id) });
}
