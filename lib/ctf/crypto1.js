import { deriveFlag, cors, needSecret, needPid } from './_lib.js';

// CRYPTO 1 — repeating-key XOR.
//
// The flag is XORed with a short repeating key and served as hex. Key length
// falls out of Hamming distance (or guessing), and each key byte falls out of
// the known plaintext "flag{". Solvable by hand, so it makes a fair first
// real crypto challenge — unlike a Caesar cipher, you attack the scheme.

const KEY = 'sk1llhub';

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  const pt = Buffer.from(deriveFlag(pid, 'crypto1'), 'utf8');
  const key = Buffer.from(KEY, 'utf8');
  const ct = Buffer.alloc(pt.length);
  for (let i = 0; i < pt.length; i++) ct[i] = pt[i] ^ key[i % key.length];

  res.json({
    scheme: 'repeating-key XOR',
    ciphertext: ct.toString('hex'),
    note: 'the key is short and lowercase ascii',
  });
}
