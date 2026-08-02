import { getSb, cors } from './_lib.js';


export default async function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;

  const sb = getSb();
  if (!sb) return res.status(500).json({ error: 'supabase not configured' });

  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'not logged in' });

  const { data: { user }, error } = await sb.auth.getUser(token);
  if (error || !user) return res.status(401).json({ error: 'invalid session' });

  const { data } = await sb.from('ctf_progress').select('level').eq('player_id', user.id);
  const solved = {};
  (data || []).forEach(r => { solved[r.level] = true; });

  return res.json({ solved });
}
