import { deriveFlag, cors, needSecret, needPid } from './_lib.js';

// FORENSICS 2 — a file that isn't in the archive index.
//
// The zip holds two entries, but only one is listed in the central directory.
// `unzip -l` and every GUI show a single harmless file; the second entry's
// local header and data are still sitting in the archive. Recovering it means
// carving for the PK\x03\x04 signature rather than trusting the index — the
// same reason "deleted" files are recoverable from a disk image.
//
// Stored uncompressed, so `strings` finds it too. The lesson is that an
// archive's table of contents is metadata, not the data itself.

let TABLE = null;
function crc32(buf) {
  if (!TABLE) {
    TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      TABLE[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function localHeader(name, data) {
  const n = Buffer.from(name, 'ascii');
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0);
  h.writeUInt16LE(20, 4);           // version needed
  h.writeUInt16LE(0, 6);            // flags
  h.writeUInt16LE(0, 8);            // method: stored
  h.writeUInt32LE(crc32(data), 14);
  h.writeUInt32LE(data.length, 18); // compressed size
  h.writeUInt32LE(data.length, 22); // uncompressed size
  h.writeUInt16LE(n.length, 26);
  h.writeUInt16LE(0, 28);           // extra length
  return Buffer.concat([h, n, data]);
}

function centralEntry(name, data, offset) {
  const n = Buffer.from(name, 'ascii');
  const h = Buffer.alloc(46);
  h.writeUInt32LE(0x02014b50, 0);
  h.writeUInt16LE(20, 4);           // version made by
  h.writeUInt16LE(20, 6);           // version needed
  h.writeUInt16LE(0, 8);            // flags
  h.writeUInt16LE(0, 10);           // method: stored
  h.writeUInt32LE(crc32(data), 16);
  h.writeUInt32LE(data.length, 20);
  h.writeUInt32LE(data.length, 24);
  h.writeUInt16LE(n.length, 28);
  h.writeUInt32LE(offset, 42);      // offset of local header
  return Buffer.concat([h, n]);
}

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  const readme = Buffer.from(
    'Case notes\n----------\nNothing of interest was recovered from this device.\n',
    'utf8',
  );
  const deleted = Buffer.from(
    `recovered fragment\n------------------\ntoken: ${deriveFlag(pid, 'forens2')}\n`,
    'utf8',
  );

  const l1 = localHeader('notes.txt', readme);
  const l2 = localHeader('.deleted/fragment.txt', deleted);   // present, unlisted

  // Central directory intentionally omits the second entry
  const cd = centralEntry('notes.txt', readme, 0);
  const cdOffset = l1.length + l2.length;

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);          // entries on this disk
  eocd.writeUInt16LE(1, 10);         // total entries
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  const zip = Buffer.concat([l1, l2, cd, eocd]);

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="evidence.zip"');
  res.status(200).send(zip);
}
