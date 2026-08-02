import { createClient } from '@supabase/supabase-js';

// Created on first use, not at import time: a client built at module scope
// throws immediately if env vars are missing, which would take down every
// function that imports this file rather than failing just the one request.
let _sb = null;
export function getSb() {
  if (_sb) return _sb;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  _sb = createClient(url, key);
  return _sb;
}
