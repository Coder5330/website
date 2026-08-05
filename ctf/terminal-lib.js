// Shared fake-terminal UI + a minimal reader for the stored (uncompressed)
// zip entries served by rev1/rev2 — small enough not to need a real unzip
// library, since sendZip() only ever stores those two challenges raw.

function mountTerminal(container, { banner, prompt = '$', onCommand }) {
  container.innerHTML = `
    <div class="term-body" id="term-body"></div>
    <div class="term-inputline">
      <span class="term-prompt">${prompt}</span>
      <input class="term-input" id="term-input" autocomplete="off" spellcheck="false" autofocus>
    </div>
  `;
  const body = container.querySelector('#term-body');
  const input = container.querySelector('#term-input');
  const history = [];
  let histIdx = -1;

  function println(text = '', cls = '') {
    const line = document.createElement('div');
    line.className = 'term-line' + (cls ? ' ' + cls : '');
    line.textContent = text;
    body.appendChild(line);
    container.scrollTop = container.scrollHeight;
  }

  if (banner) banner.split('\n').forEach(l => println(l, 'term-banner'));

  input.addEventListener('keydown', async e => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (histIdx > 0) { histIdx--; input.value = history[histIdx]; }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx < history.length - 1) { histIdx++; input.value = history[histIdx]; }
      else { histIdx = history.length; input.value = ''; }
      return;
    }
    if (e.key !== 'Enter') return;

    const cmd = input.value;
    input.value = '';
    if (!cmd.trim()) return;
    history.push(cmd);
    histIdx = history.length;
    println(`${prompt} ${cmd}`, 'term-echo');

    try {
      const out = await onCommand(cmd.trim());
      (Array.isArray(out) ? out : [out]).forEach(l => println(String(l ?? '')));
    } catch (err) {
      println('error: ' + (err?.message || err), 'term-err');
    }
  });

  container.addEventListener('click', () => input.focus());
  return { println };
}

// Reads every locally-stored (method 0) entry out of a zip ArrayBuffer,
// including ones missing from the central directory — this deliberately
// does NOT trust the index, same as solving forens2 requires.
function readStoredZipEntries(buf) {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const entries = {};
  let pos = 0;
  while (pos < bytes.length - 4) {
    if (view.getUint32(pos, true) !== 0x04034b50) { pos++; continue; }
    const method = view.getUint16(pos + 8, true);
    const compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const name = new TextDecoder().decode(bytes.slice(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    if (method === 0) {
      entries[name] = new TextDecoder().decode(bytes.slice(dataStart, dataStart + compSize));
    }
    pos = dataStart + compSize;
  }
  return entries;
}
