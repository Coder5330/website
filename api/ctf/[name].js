import { routes } from '../../lib/ctf/index.js';

// One serverless function fronting every CTF endpoint. /api/ctf/web1 and
// friends all land here and get dispatched by name.

export default function handler(req, res) {
  const handlerFn = routes[String(req.query.name || '')];
  if (!handlerFn) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.status(404).json({ error: 'unknown challenge', available: Object.keys(routes) });
  }
  return handlerFn(req, res);
}
