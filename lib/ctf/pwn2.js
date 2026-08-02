import { deriveFlag, cors, needSecret, needPid } from './_lib.js';

// PWN 2 — prototype pollution into auth bypass.
//
// User-supplied settings are deep-merged into an object without filtering
// __proto__, so a crafted body writes onto Object.prototype. A later access
// check reads a property that was never set on its own object and inherits
// the attacker's value instead.
//
// POST { settings: { … } }

function merge(target, source) {
  for (const key in source) {
    // Missing: if (key === '__proto__' || key === 'constructor') continue
    if (source[key] && typeof source[key] === 'object') {
      if (!target[key] || typeof target[key] !== 'object') target[key] = {};
      merge(target[key], source[key]);
    } else {
      target[key] = source[key];
    }
  }
  return target;
}

export default function handler(req, res) {
  if (cors(req, res, 'POST, GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  if (req.method === 'GET') {
    return res.json({
      usage: 'POST {"settings":{"theme":"dark"}}',
      note: 'your settings are merged into the session, then access is checked',
    });
  }

  const settings = (req.body && req.body.settings) || {};

  try {
    // Fresh objects each request — pollution has to come from the merge itself
    const session = merge({ theme: 'light', lang: 'en' }, settings);

    // A separate object that was never given isAdmin
    const perms = {};
    if (perms.isAdmin === true) {
      return res.json({ session: { theme: session.theme }, flag: deriveFlag(pid, 'pwn2') });
    }

    return res.json({ session: { theme: session.theme, lang: session.lang }, admin: false });
  } finally {
    // Serverless instances are reused, so a polluted prototype would leak into
    // later requests from other players. Undo it before returning.
    delete Object.prototype.isAdmin;
  }
}
