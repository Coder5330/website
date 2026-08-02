// Challenge registry. These live outside api/ so Vercel bundles them into the
// single dynamic route instead of turning each one into its own serverless
// function — the Hobby plan allows 12 per deployment and there are 14 here.

import web1 from './web1.js';
import web2 from './web2.js';
import crypto1 from './crypto1.js';
import crypto2 from './crypto2.js';
import forens1 from './forens1.js';
import forens2 from './forens2.js';
import rev1 from './rev1.js';
import rev2 from './rev2.js';
import pwn1 from './pwn1.js';
import pwn2 from './pwn2.js';
import whoami from './whoami.js';
import submit from './submit.js';
import progress from './progress.js';

export const routes = {
  web1, web2, crypto1, crypto2, forens1, forens2,
  rev1, rev2, pwn1, pwn2, whoami, submit, progress,
};
