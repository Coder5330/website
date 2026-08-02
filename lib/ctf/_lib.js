// Shared helpers for the CTF endpoints.
//
// Flags are derived per player rather than stored: each one is an HMAC of the
// player's id and the challenge name, keyed by CTF_SECRET. That means no flag
// value ever exists in this (public) repo, and a flag copied from a classmate
// won't validate for the person submitting it.

import crypto from 'crypto';
import zlib from 'zlib';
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

// ── Minimal zip writer ──────────────────────────────────────────────────────
// Used to ship challenges as a downloadable folder of files rather than a
// single inline blob the browser just renders as text.

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function zipLocalHeader(name, raw, stored, method) {
  const n = Buffer.from(name, 'ascii');
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0);
  h.writeUInt16LE(20, 4);            // version needed
  h.writeUInt16LE(0, 6);             // flags
  h.writeUInt16LE(method, 8);        // 0 = stored, 8 = deflate
  h.writeUInt32LE(crc32(raw), 14);
  h.writeUInt32LE(stored.length, 18); // compressed size
  h.writeUInt32LE(raw.length, 22);    // uncompressed size
  h.writeUInt16LE(n.length, 26);
  h.writeUInt16LE(0, 28);            // extra length
  return Buffer.concat([h, n, stored]);
}

function zipCentralEntry(name, raw, stored, method, offset) {
  const n = Buffer.from(name, 'ascii');
  const h = Buffer.alloc(46);
  h.writeUInt32LE(0x02014b50, 0);
  h.writeUInt16LE(20, 4);            // version made by
  h.writeUInt16LE(20, 6);            // version needed
  h.writeUInt16LE(0, 8);             // flags
  h.writeUInt16LE(method, 10);
  h.writeUInt32LE(crc32(raw), 16);
  h.writeUInt32LE(stored.length, 20);
  h.writeUInt32LE(raw.length, 24);
  h.writeUInt16LE(n.length, 28);
  h.writeUInt32LE(offset, 42);       // offset of local header
  return Buffer.concat([h, n]);
}

// files: [{ name, data: Buffer, hidden?: bool, compress?: bool }]
// hidden entries are written (recoverable by carving) but left out of the
// central directory, so `unzip -l` and GUIs never list them. compress uses
// real DEFLATE, so `strings`/`cat` show compressed garbage instead of the
// plaintext — solving requires locating the entry and inflating it.
export function buildZip(files) {
  let offset = 0;
  const locals = [];
  const centrals = [];
  for (const f of files) {
    const raw = f.data;
    const method = f.compress ? 8 : 0;
    const stored = f.compress ? zlib.deflateRawSync(raw) : raw;
    const local = zipLocalHeader(f.name, raw, stored, method);
    locals.push(local);
    if (!f.hidden) centrals.push(zipCentralEntry(f.name, raw, stored, method, offset));
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(centrals.length, 8);
  eocd.writeUInt16LE(centrals.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

export function sendZip(res, filename, files) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(buildZip(files));
}
