// CTF level 2 — the key leaks via a response header on /api/headers.
export default function handler(req, res) {
  const key = req.headers['x-key'];
  const FLAG = process.env.CTF_FLAG_LEVEL2;

  if (!FLAG) return res.status(500).json({ error: 'challenge not configured' });

  if (key === 'k3y_f0und') {
    res.json({ flag: FLAG });
  } else {
    res.status(403).json({ error: 'wrong key' });
  }
}
