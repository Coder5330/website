import crypto from 'crypto';
import { deriveFlag, cors, needSecret, needPid } from './_lib.js';

// CRYPTO 2 — hash length extension.
//
// The "MAC" is sha256(secret || message), which is forgeable without knowing
// the secret: SHA-256 state is just its output, so an attacker resumes the
// hash from the given digest and appends their own data. The secret's length
// is published, which is all that's missing to build the glue padding.
//
// GET  ?pid=…                    -> sample message + its MAC + secret length
// GET  ?pid=…&msg=<hex>&mac=<hex> -> flag if the MAC is valid and grants admin

const SUFFIX_SECRET = 'ctf-len-ext'; // stands in for the unknown key

function keyFor(pid) {
  // Per-player secret, still a fixed published length
  return crypto.createHmac('sha256', SUFFIX_SECRET).update(pid).digest('hex').slice(0, 16);
}

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  const key = keyFor(pid);
  const base = 'user=guest&role=user';

  if (!req.query.msg) {
    return res.json({
      scheme: 'mac = sha256(secret || message)',
      secret_length: key.length,
      message: Buffer.from(base, 'utf8').toString('hex'),
      mac: crypto.createHash('sha256').update(key + base).digest('hex'),
      goal: 'submit a message containing &role=admin with a valid mac',
      usage: '?pid=…&msg=<hex>&mac=<hex>',
    });
  }

  let msg;
  try {
    msg = Buffer.from(String(req.query.msg), 'hex').toString('latin1');
  } catch {
    return res.status(400).json({ error: 'msg must be hex' });
  }

  const expected = crypto.createHash('sha256').update(key + msg, 'latin1').digest('hex');
  if (String(req.query.mac).toLowerCase() !== expected) {
    return res.status(401).json({ error: 'bad mac' });
  }

  // Last occurrence wins, which is what makes the appended data useful
  const role = msg.split('role=').pop().split('&')[0];
  if (role !== 'admin') return res.status(403).json({ error: 'not admin', role });

  return res.json({ flag: deriveFlag(pid, 'crypto2') });
}
