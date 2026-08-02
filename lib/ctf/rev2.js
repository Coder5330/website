import { deriveFlag, cors, needSecret, needPid, sendZip } from './_lib.js';

// REVERSING 2 — custom bytecode VM.
//
// Ships as three files: the interpreter, the program it runs, and a README —
// same shape as a real "reverse this VM" challenge. The program checks input
// a byte at a time using ops the player has to work out from the dispatch
// loop. Nothing is hidden by obfuscation here — the difficulty is
// understanding an instruction set you've never seen, which is what
// reversing actually is.
//
// Ops: 0=PUSH imm, 1=LOAD i, 2=XOR, 3=ADD, 4=EQ, 5=HALT

export default function handler(req, res) {
  if (cors(req, res, 'GET, OPTIONS')) return;
  if (needSecret(res)) return;
  const pid = needPid(req, res); if (!pid) return;

  const flag = deriveFlag(pid, 'rev2');
  const pass = 'byt3c0d3';

  // Per byte: ((input[i] ^ 0x5b) + 17) must equal the constant
  const prog = [];
  [...pass].forEach((c, i) => {
    prog.push(1, i);                                   // LOAD input[i]
    prog.push(0, 0x5b);                                // PUSH 0x5b
    prog.push(2);                                      // XOR
    prog.push(0, 17);                                  // PUSH 17
    prog.push(3);                                      // ADD
    prog.push(0, ((c.charCodeAt(0) ^ 0x5b) + 17));     // PUSH expected
    prog.push(4);                                      // EQ
  });
  prog.push(5);                                        // HALT

  const maskKey = [...pass].map(c => c.charCodeAt(0));
  const masked = [...flag].map((c, i) => c.charCodeAt(0) ^ maskKey[i % maskKey.length]);

  const vm = `// Ops: 0=PUSH imm, 1=LOAD input[i], 2=XOR, 3=ADD, 4=EQ, 5=HALT
function run(prog, masked, input) {
  var pc = 0, st = [], ok = true;
  while (pc < prog.length) {
    var op = prog[pc++];
    if (op === 0) st.push(prog[pc++]);
    else if (op === 1) st.push(input.charCodeAt(prog[pc++]) || 0);
    else if (op === 2) st.push(st.pop() ^ st.pop());
    else if (op === 3) st.push(st.pop() + st.pop());
    else if (op === 4) { if (st.pop() !== st.pop()) ok = false; }
    else if (op === 5) break;
  }
  if (!ok) return 'nope';
  var out = '';
  for (var i = 0; i < masked.length; i++) out += String.fromCharCode(masked[i] ^ input.charCodeAt(i % input.length));
  return out;
}
module.exports = { run };
`;

  const program = JSON.stringify({ prog, masked }, null, 2);

  const readme = `little-machine
==============

vm.js implements a tiny stack VM. program.json is a program for it, plus the
flag masked against whatever input the program accepts.

Run it once you know the input:
  node -e "console.log(require('./vm.js').run(require('./program.json').prog, require('./program.json').masked, 'your-guess'))"

Work out the opcodes from vm.js, then trace program.json by hand.
`;

  sendZip(res, 'rev2.zip', [
    { name: 'vm.js', data: Buffer.from(vm, 'utf8') },
    { name: 'program.json', data: Buffer.from(program, 'utf8') },
    { name: 'README.txt', data: Buffer.from(readme, 'utf8') },
  ]);
}
