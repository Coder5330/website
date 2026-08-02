import { next } from '@vercel/functions';

// Server-side enforcement of the games school-hours block. Runs on Vercel's
// Edge runtime — no Node built-ins, only Web APIs (fetch, crypto.subtle).
//
// This is the real gate: a blocked visitor gets this Response back instead
// of the game's actual HTML/JS, so there is nothing to bypass by editing
// localStorage, the system clock, or devtools — none of that code ever
// reaches the browser. The old client-side game-gate.js could always be
// defeated by a visitor who controlled their own browser; this can't be,
// short of a bug in this file or a compromised secret.
//
// config.matcher below is deliberately an explicit list, not a broad
// pattern — middleware runs for every route by default, so getting this
// wrong risks blocking (or failing to block) the entire site.

const START = 7 * 60;       // 07:00
const END = 13 * 60 + 30;   // 13:30

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const GAME_BYPASS_SECRET = process.env.GAME_BYPASS_SECRET || '';

// Server clock is UTC regardless of region; shift by a fixed offset rather
// than depending on any local timezone configuration.
function nowSingaporeMinutes() {
  const shifted = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

async function isForceBlocked() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return false; // fail open if unconfigured
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/site_settings?key=eq.games_force_block&select=value`,
      { headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` } }
    );
    if (!r.ok) return false;
    const rows = await r.json();
    return rows?.[0]?.value === 'true';
  } catch {
    return false; // a Supabase outage shouldn't take every game offline too
  }
}

function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

function toHex(buf) {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Verifies the cookie set by /api/games-bypass, which only issues it after
// checking the caller's Supabase session and role server-side. Middleware
// never trusts the client — only this signature, checked fresh every time.
async function hasValidBypass(request) {
  if (!GAME_BYPASS_SECRET) return false;
  const cookie = getCookie(request, 'gb');
  if (!cookie) return false;

  const dot = cookie.indexOf('.');
  if (dot === -1) return false;
  const json = cookie.slice(0, dot);
  const sig = cookie.slice(dot + 1);
  if (!json || !sig) return false;

  try {
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(GAME_BYPASS_SECRET),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(json));
    if (toHex(mac) !== sig) return false;

    let b64 = json.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const payload = JSON.parse(atob(b64));
    return typeof payload.exp === 'number' && Date.now() < payload.exp;
  } catch {
    return false;
  }
}

function closedPage(message) {
  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Games closed</title>
<style>
  body{background:#0f172a;color:#e5e7eb;min-height:100vh;margin:0;display:flex;flex-direction:column;
    align-items:center;justify-content:center;text-align:center;padding:24px;
    font-family:'JetBrains Mono',monospace}
  .eyebrow{font-size:10px;letter-spacing:3px;color:#00f5ff;margin-bottom:14px}
  h1{font-size:20px;color:#f1f5f9;margin-bottom:10px}
  p{font-size:13px;color:#94a3b8;max-width:360px;line-height:1.7;margin-bottom:22px}
  a{padding:10px 20px;background:rgba(0,245,255,0.1);border:1px solid rgba(0,245,255,0.3);
    border-radius:8px;color:#00f5ff;text-decoration:none;font-size:12px;letter-spacing:1px}
</style></head><body>
  <div class="eyebrow">SKILL HUB</div>
  <h1>Games are closed right now</h1>
  <p>${message}</p>
  <a href="/index.html">back to homepage</a>
</body></html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

export const config = {
  matcher: [
    '/typing', '/typing/:path*',
    '/clicker', '/clicker/:path*',
    '/cps', '/cps/:path*',
    '/piano', '/piano/:path*',
    '/math_game', '/math_game/:path*',
    '/slushie', '/slushie/:path*',
    '/typerace', '/typerace/:path*',
    '/minecraft', '/minecraft/:path*',
    '/infinite', '/infinite/:path*',
    '/chess', '/chess/:path*',
  ],
};

export default async function middleware(request) {
  // Force-block applies regardless of time of day, and — deliberately —
  // regardless of the bypass cookie, since the whole point is letting staff
  // preview exactly what a student sees.
  if (await isForceBlocked()) {
    return closedPage('Games are temporarily closed.');
  }

  const mins = nowSingaporeMinutes();
  if (mins < START || mins >= END) {
    return next();
  }

  if (await hasValidBypass(request)) {
    return next();
  }

  return closedPage('Games are available outside school hours (7:00 AM – 1:30 PM). Come back after 1:30 PM.');
}
