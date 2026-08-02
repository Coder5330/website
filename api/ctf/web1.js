import { deriveFlag, cors, needSecret, needPid, b64url, hmac } from './_lib.js';

// WEB 1 — "none algorithm" JWT bypass.
//
// The signature is genuinely verified, so editing the payload fails. The bug
// is that the token picks its own algorithm: alg:none skips verification
// entirely. Touches no database, so a solve can't reach anything real.

const decodeSeg = seg => JSON.parse(Buffer.from(seg, 'base64url').toString('utf8'));

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  if (req.query.issue) {
    const h = b64url({ alg: 'HS256', typ: 'JWT' });
    const p = b64url({ user: 'guest', role: 'guest', pid });
    return res.json({ token: `${h}.${p}.${hmac(`${h}.${p}`)}` });
  }

  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'no token — GET ?issue=1&pid=… for one' });

  const parts = token.split('.');
  if (parts.length < 2) return res.status(400).json({ error: 'malformed token' });

  let header, payload;
  try {
    header = decodeSeg(parts[0]);
    payload = decodeSeg(parts[1]);
  } catch {
    return res.status(400).json({ error: 'malformed token' });
  }

  // The flaw: the token gets to choose how it is verified.
  if (String(header.alg).toLowerCase() !== 'none') {
    if (parts[2] !== hmac(`${parts[0]}.${parts[1]}`)) {
      return res.status(401).json({ error: 'bad signature' });
    }
  }

  if (payload.role === 'admin') return res.json({ flag: deriveFlag(pid, 'web1') });
  return res.status(403).json({ error: 'access denied', role: payload.role });
}
