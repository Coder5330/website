import { createClient } from '@supabase/supabase-js';
import { cors } from './_lib.js';

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

export default async function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;

  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'not logged in' });

  const { data: { user }, error } = await sb.auth.getUser(token);
  if (error || !user) return res.status(401).json({ error: 'invalid session' });

  const { data } = await sb.from('ctf_progress').select('level').eq('player_id', user.id);
  const solved = {};
  (data || []).forEach(r => { solved[r.level] = true; });

  return res.json({ solved });
}
