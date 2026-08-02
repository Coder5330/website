// Shared helpers for the CTF endpoints.
//
// Flags are derived per player rather than stored: each one is an HMAC of the
// player's id and the challenge name, keyed by CTF_SECRET. That means no flag
// value ever exists in this (public) repo, and a flag copied from a classmate
// won't validate for the person submitting it.

import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

export const SECRET = process.env.CTF_SECRET || '';

// Created on first use rather than at import time: these modules now share a
// single serverless function, so a client built at module scope would take
// every challenge down with it whenever the env vars were missing.
let _sb = null;
export function getSb() {
  if (_sb) return _sb;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  _sb = createClient(url, key);
  return _sb;
}

export const CHALLENGES = [
  'web1', 'web2', 'crypto1', 'crypto2', 'forens1',
  'forens2', 'rev1', 'rev2', 'pwn1', 'pwn2',
];

// Opaque per-player id. Derived from the Supabase user id so it's stable and
// unguessable, and so nothing about the account leaks into challenge URLs.
export function playerId(userId) {
  return crypto.createHmac('sha256', SECRET).update(`pid:${userId}`).digest('hex').slice(0, 12);
}

export function deriveFlag(pid, name) {
  const h = crypto.createHmac('sha256', SECRET).update(`${pid}:${name}`).digest('hex').slice(0, 16);
  return `flag{${name}_${h}}`;
}

export function cors(req, res, methods = 'GET, POST, OPTIONS') {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Key');
  return req.method === 'OPTIONS' ? (res.status(200).end(), true) : false;
}

// Challenges fail loudly rather than falling back to something guessable.
export function needSecret(res) {
  if (!SECRET) {
    res.status(500).json({ error: 'challenge not configured: set CTF_SECRET' });
    return true;
  }
  return false;
}

// Every challenge is scoped to a player. No pid, no flag.
export function needPid(req, res) {
  const pid = String(req.query.pid || '');
  if (!/^[0-9a-f]{12}$/.test(pid)) {
    res.status(400).json({ error: 'missing ?pid= — get yours from the CTF page' });
    return null;
  }
  return pid;
}

export const b64url = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
export const hmac = (data, secret = SECRET) =>
  crypto.createHmac('sha256', secret).update(data).digest('base64url');
