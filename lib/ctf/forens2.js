import { deriveFlag, cors, needSecret, needPid, buildZip } from './_lib.js';

// FORENSICS 2 — a file that isn't in the archive index.
//
// The archive holds two entries, but only one is listed in the central
// directory. `unzip -l` and every GUI show a single harmless file; the
// second entry's local header and data are still sitting in the bytes.
// Recovering it means carving for the PK\x03\x04 signature rather than
// trusting the index — the same reason "deleted" files are recoverable from
// a disk image.
//
// Shipped as a .dd (raw disk image, fitting the "seized device" framing)
// with an octet-stream content type rather than as a plain .zip: Safari's
// "Open safe files after downloading" auto-extracts recognized archive
// types on click and deletes the original, which would silently destroy
// the hidden entry before the player ever sees it. .dd isn't on that list,
// so the file survives regardless of that setting. It's still exactly a
// zip archive inside — `unzip`, `file`, `strings` etc. all work on it as-is.

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  const image = buildZip([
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

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="evidence.dd"');
  res.status(200).send(image);
}
