import { deriveFlag, cors, needSecret, needPid, sendZip } from './_lib.js';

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

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  sendZip(res, 'evidence.zip', [
    {
      name: 'notes.txt',
      data: Buffer.from('Case notes\n----------\nNothing of interest was recovered from this device.\n', 'utf8'),
    },
    {
      name: '.deleted/fragment.txt',
      data: Buffer.from(`recovered fragment\n------------------\ntoken: ${deriveFlag(pid, 'forens2')}\n`, 'utf8'),
      hidden: true, // present in the bytes, absent from the central directory
    },
  ]);
}
