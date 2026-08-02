import { deriveFlag, cors, needSecret, needPid } from './_lib.js';

// WEB 2 — IDOR (insecure direct object reference).
//
// You are authenticated as user 3, and the endpoint returns whatever note id
// you ask for without ever checking who owns it. The single most common real
// web bug there is.

const NOTES = {
  1:    { owner: 1, title: 'shopping',      body: 'milk, eggs, bread' },
  2:    { owner: 2, title: 'todo',          body: 'finish the slides' },
  3:    { owner: 3, title: 'my note',       body: 'nothing interesting in here' },
  4:    { owner: 3, title: 'reminder',      body: 'water the plants, and stop pinging admin about note 1337, it is not for you' },
  1337: { owner: 1, title: 'admin backup',  body: null }, // filled per player
};

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  const me = 3; // the session is fine — the authorisation is what's missing
  const id = Number(req.query.id);

  if (!id) {
    const mine = Object.entries(NOTES)
      .filter(([, n]) => n.owner === me)
      .map(([nid, n]) => ({ id: Number(nid), title: n.title }));
    return res.json({ user: me, notes: mine, hint: 'add &id=<n>' });
  }

  const note = NOTES[id];
  if (!note) return res.status(404).json({ error: 'no such note' });

  // Missing: if (note.owner !== me) return res.status(403)...
  return res.json({
    id,
    owner: note.owner,
    title: note.title,
    body: id === 1337 ? deriveFlag(pid, 'web2') : note.body,
  });
}
