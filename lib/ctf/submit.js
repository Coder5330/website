import { getSb, playerId, deriveFlag, CHALLENGES, cors, needSecret } from './_lib.js';

// Flags are re-derived for the submitting player, so a flag lifted from a
// classmate simply won't match.


export default async function handler(req, res) {
  if (cors(req, res, 'POST, OPTIONS')) return;
  if (needSecret(res)) return;
  if (req.method !== 'POST') return res.status(405).end();

  const sb = getSb();
  if (!sb) return res.status(500).json({ error: 'supabase not configured' });

  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'not logged in' });

  const { data: { user }, error } = await sb.auth.getUser(token);
  if (error || !user) return res.status(401).json({ error: 'invalid session' });

  const { level, flag } = req.body || {};
  if (!CHALLENGES.includes(level)) return res.status(400).json({ error: 'unknown level' });

  const expected = deriveFlag(playerId(user.id), level);
  if (String(flag || '').trim() !== expected) return res.json({ correct: false });

  await sb.from('ctf_progress').upsert(
    { player_id: user.id, level },
    { onConflict: 'player_id,level' }
  );

  return res.json({ correct: true });
}
