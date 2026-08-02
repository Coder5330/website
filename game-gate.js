// game-gate.js — include on every game page, right after auth-guard.js.
//
// Blocks access to games 7:00–13:30 local time (school hours). Admins and
// owners are exempt so staff can still test pages during that window. This
// is a soft nudge, not a security control — it reads the browser's clock,
// which a student can trivially change.
//
// site_settings.games_force_block overrides the schedule entirely: when set,
// every visitor is blocked regardless of time or role — including admins
// and owners, on purpose, so staff can preview the exact overlay a student
// sees without waiting for school hours. Toggle it from the owner panel,
// which lives outside game-gate.js's reach so there's no lockout risk.

(async () => {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return; // auth-guard.js already handles unauthenticated visitors

  const { data: forceRow } = await sb.from('site_settings').select('value').eq('key', 'games_force_block').maybeSingle();
  const forced = forceRow?.value === 'true';

  if (!forced) {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    const START = 7 * 60;        // 07:00
    const END = 13 * 60 + 30;    // 13:30
    if (mins < START || mins >= END) return; // outside school hours

    const { data: me } = await sb.from('users').select('role').eq('id', session.user.id).single();
    if (me?.role === 'admin' || me?.role === 'owner') return;
  }

  const overlay = document.createElement('div');
  overlay.style.cssText = `
    position:fixed; inset:0; z-index:99999; display:flex; flex-direction:column;
    align-items:center; justify-content:center; text-align:center; padding:24px;
    background:rgba(15,23,42,0.97); backdrop-filter:blur(6px);
    font-family:'JetBrains Mono', monospace; color:#e5e7eb;
  `;
  overlay.innerHTML = `
    <div style="font-size:10px;letter-spacing:3px;color:#00f5ff;margin-bottom:14px">SKILL HUB</div>
    <div style="font-size:20px;font-weight:600;color:#f1f5f9;margin-bottom:10px">Games are closed right now</div>
    <div style="font-size:13px;color:#94a3b8;max-width:360px;line-height:1.7;margin-bottom:22px">
      ${forced
        ? 'Games are temporarily closed.'
        : 'Games are available outside school hours (7:00 AM – 1:30 PM). Come back after 1:30 PM.'}
    </div>
    <a href="/index.html" style="padding:10px 20px;background:rgba(0,245,255,0.1);border:1px solid rgba(0,245,255,0.3);
      border-radius:8px;color:#00f5ff;text-decoration:none;font-size:12px;letter-spacing:1px">
      back to homepage
    </a>
  `;
  document.documentElement.appendChild(overlay);
  document.body.style.overflow = 'hidden';
})();
