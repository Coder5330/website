// shared supabase client — include this before any other script that needs it
const SUPABASE_URL = 'https://kfwdknxtwimlqypitwwf.supabase.co';
// Publishable key — safe to ship to the browser, same as the anon key it
// replaces. The legacy eyJ… anon/service_role keys are deprecated end of 2026.
const SUPABASE_KEY = 'sb_publishable_S64o_XhnZlT5gw_AlawimQ_ZuKxeQkz';
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// One-time cleanup: remove old localStorage keys no longer used
(function() {
  const staleKeys = ['_st', 'pianoTilesLeaderboard', 'slushieScores'];
  staleKeys.forEach(k => localStorage.removeItem(k));
  // Remove any brute-force / reset attempt keys (_fa_* and _pra_*)
  Object.keys(localStorage)
    .filter(k => k.startsWith('_fa_') || k.startsWith('_pra_') || k.startsWith('_sr_') || k.startsWith('mc3d_'))
    .forEach(k => localStorage.removeItem(k));
})();
