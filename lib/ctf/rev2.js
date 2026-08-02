import { deriveFlag, cors, needSecret, needPid } from './_lib.js';

// REVERSING 2 — custom bytecode VM.
//
// Serves an interpreter plus a program for it. The program checks the input a
// byte at a time using ops the player has to work out from the dispatch loop.
// Nothing is hidden by obfuscation here — the difficulty is understanding an
// instruction set you've never seen, which is what reversing actually is.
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

  const js = `// A tiny VM and a program for it. Find the input the program accepts.
var PROG=${JSON.stringify(prog)},MASKED=${JSON.stringify(masked)};
function run(input){
  var pc=0,st=[],ok=true;
  while(pc<PROG.length){
    var op=PROG[pc++];
    if(op===0)st.push(PROG[pc++]);
    else if(op===1)st.push((input.charCodeAt(PROG[pc++])||0));
    else if(op===2)st.push(st.pop()^st.pop());
    else if(op===3)st.push(st.pop()+st.pop());
    else if(op===4){if(st.pop()!==st.pop())ok=false;}
    else if(op===5)break;
  }
  if(!ok)return 'nope';
  var o='';for(var i=0;i<MASKED.length;i++)o+=String.fromCharCode(MASKED[i]^input.charCodeAt(i%input.length));
  return o;
}
// run('????????')
`;

  res.setHeader('Content-Type', 'application/javascript');
  res.status(200).send(js);
}
