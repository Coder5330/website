import { deriveFlag, cors, needSecret, needPid, sendZip } from './_lib.js';

// REVERSING 1 — obfuscated key check.
//
// Ships as a small challenge folder: the script plus a README, same shape as
// a real reversing challenge. unlock() validates a password by transforming
// it and comparing against a baked-in array. The transform is invertible, so
// the password falls out of reading the code rather than brute force.
// Entering it prints the flag, which is XOR-masked in the source so it can't
// just be read off.

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  const flag = deriveFlag(pid, 'rev1');
  const pass = 'r3v3rs3_m3';

  // check(p): (charCode * 7 ^ 0x2a) + index
  const target = [...pass].map((c, i) => ((c.charCodeAt(0) * 7) ^ 0x2a) + i);

  // Flag bytes masked with a key derived from the password
  const maskKey = [...pass].map(c => c.charCodeAt(0));
  const masked = [...flag].map((c, i) => c.charCodeAt(0) ^ maskKey[i % maskKey.length]);

  const chall = `var _0x1f=${JSON.stringify(target)},_0x2c=${JSON.stringify(masked)};
function _t(p){return [].map.call(p,function(c,i){return ((c.charCodeAt(0)*7)^0x2a)+i;});}
function _u(k){var o='';for(var i=0;i<_0x2c.length;i++){o+=String.fromCharCode(_0x2c[i]^k.charCodeAt(i%k.length));}return o;}
function unlock(p){
  var t=_t(p);
  if(t.length!==_0x1f.length)return 'nope';
  for(var i=0;i<t.length;i++)if(t[i]!==_0x1f[i])return 'nope';
  return _u(p);
}
module.exports = { unlock };
`;

  const readme = `keygen-me
=========

unlock() in chall.js takes a password and returns the flag if it's correct.

Run it:
  node -e "console.log(require('./chall.js').unlock('your-guess'))"

Or just read the code — the checks it runs are all invertible.
`;

  sendZip(res, 'rev1.zip', [
    { name: 'chall.js', data: Buffer.from(chall, 'utf8') },
    { name: 'README.txt', data: Buffer.from(readme, 'utf8') },
  ]);
}
