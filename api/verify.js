import crypto from 'crypto';

// CTF level 1 — deliberately vulnerable JWT verification.
//
// The signature IS checked, so simply editing the payload fails. The bug is
// that the token's own `alg` header is trusted: a token claiming `alg:none`
// skips verification entirely. Forging admin means stripping the signature
// and setting alg to none — the classic "none algorithm" flaw.
//
// Self-contained on purpose: no database access, so solving it can't reach
// anything real.

const SECRET = process.env.CTF_JWT_SECRET;
const FLAG = process.env.CTF_FLAG_LEVEL1;

const b64url = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const decodeSeg = seg => JSON.parse(Buffer.from(seg, 'base64url').toString('utf8'));

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (!SECRET || !FLAG) return res.status(500).json({ error: 'challenge not configured' });

  // Hand out a signed guest token so players have something to work from
  if (req.query.issue) {
    const header = b64url({ alg: 'HS256', typ: 'JWT' });
    const payload = b64url({ role: 'guest' });
    const sig = crypto.createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
    return res.json({ token: `${header}.${payload}.${sig}` });
  }

  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'no token' });

  const parts = token.split('.');
  if (parts.length < 2) return res.status(400).json({ error: 'invalid token' });

  let header, payload;
  try {
    header = decodeSeg(parts[0]);
    payload = decodeSeg(parts[1]);
  } catch {
    return res.status(400).json({ error: 'invalid token' });
  }

  // The flaw: the token gets to choose how it's verified.
  if (String(header.alg).toLowerCase() !== 'none') {
    const expected = crypto
      .createHmac('sha256', SECRET)
      .update(`${parts[0]}.${parts[1]}`)
      .digest('base64url');
    if (parts[2] !== expected) return res.status(401).json({ error: 'bad signature' });
  }

  if (payload.role === 'admin') return res.json({ flag: FLAG });
  return res.status(403).json({ error: 'access denied' });
}
