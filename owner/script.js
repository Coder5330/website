let userMap = {};     // id -> { email, display_name }
let nameMap = {};     // email -> real name (from private student_name_map table)

function _esc(str) {
  return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

(async () => {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { window.location.href = '/auth/index.html'; return; }

  const { data: me } = await sb.from('users').select('role').eq('id', session.user.id).single();
  if (!me || me.role !== 'owner') {
    window.location.href = '/';
    return;
  }

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === 'tab-' + tab));
    };
  });

  // Fetch private name map first
  const { data: nameRows } = await sb.from('student_name_map').select('email, name');
  (nameRows || []).forEach(r => { nameMap[r.email] = r.name; });

  // Fetch users first so scores/ctf can show emails
  await loadUsers();
  loadScores();
  loadCtf();
  loadBlacklist();
  loadFlags();
  loadSessions();
  loadPastSessions();

  // All Chats — only for protected users
  const { data: meRow } = await sb.from('users').select('protected').eq('id', session.user.id).single();
  if (meRow?.protected) {
    document.getElementById('tab-btn-allchats').style.display = '';
    loadAllChats();
  }
  loadEmails();
  loadFeedback();
  loadSiteToggles();
  setInterval(loadSessions, 15000);
})();

// ── Users ────────────────────────────────────────────────────────────────────

async function loadUsers() {
  const el = document.getElementById('tab-users');
  const { data, error } = await sb.from('users').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) { el.innerHTML = `<p class="muted">Error: ${error.message}</p>`; return; }
  if (!data.length) { el.innerHTML = '<p class="muted">No users yet.</p>'; return; }

  data.forEach(u => { userMap[u.id] = { email: u.email, display_name: u.display_name, last_seen: u.last_seen }; });

  const rows = data.map(u => {
    const joined = u.created_at ? new Date(u.created_at).toLocaleDateString() : '—';
    const realName = nameMap[u.email];
    return `
    <tr>
      <td>${_esc(u.email) || '—'}</td>
      <td>${realName ? `<span style="color:#86efac;font-weight:600">${_esc(realName)}</span>` : '<span style="color:#475569">—</span>'}</td>
      <td>${u.display_name ? _esc(u.display_name) : '<span style="color:#475569">—</span>'}</td>
      <td>
        <select class="role-select" data-uid="${u.id}" data-orig="${u.role}">
          <option value="user"  ${u.role==='user'  ? 'selected':''}>user</option>
          <option value="admin" ${u.role==='admin' ? 'selected':''}>admin</option>
          <option value="owner" ${u.role==='owner' ? 'selected':''}>owner</option>
        </select>
      </td>
      <td>
        <button class="btn-save" data-uid="${u.id}" onclick="saveRole(this)">save</button>
        <span class="save-st" id="st-${u.id}"></span>
      </td>
      <td style="color:#475569;font-size:11px">${joined}</td>
      <td class="mono">${u.id}</td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">USERS</span>
        <span class="table-count">${data.length} rows</span>
        <button class="btn-csv" onclick="exportUsersCsv()">⬇ CSV</button>
      </div>
      <table class="data-table">
        <thead><tr><th>Email</th><th>Real Name</th><th>Display Name</th><th>Role</th><th></th><th>Joined</th><th>ID</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;

  el._userData = data;
}

function exportUsersCsv() {
  const data = document.getElementById('tab-users')._userData || [];
  downloadCsv('users.csv',
    ['Email', 'Real Name', 'Display Name', 'Role', 'Joined', 'ID'],
    data.map(u => [
      u.email || '',
      nameMap[u.email] || '',
      u.display_name || '',
      u.role || '',
      u.created_at ? new Date(u.created_at).toLocaleDateString() : '',
      u.id
    ])
  );
}

async function saveRole(btn) {
  const uid = btn.dataset.uid;
  const sel = document.querySelector(`.role-select[data-uid="${uid}"]`);
  const st  = document.getElementById('st-' + uid);
  const role = sel.value;

  btn.disabled = true;
  st.textContent = 'saving…'; st.className = 'save-st';

  const { error } = await sb.from('users').update({ role }).eq('id', uid);
  btn.disabled = false;

  if (error) {
    const msg = error.message.includes('protected') ? 'Protected — cannot change.'
              : error.message.includes('owner')     ? 'Last owner — cannot remove.'
              : error.message.includes('admin')     ? 'Last admin — cannot remove.'
              : error.message;
    st.textContent = msg; st.className = 'save-st err';
  } else {
    st.textContent = 'saved!'; st.className = 'save-st';
    sel.dataset.orig = role;
    setTimeout(() => { st.textContent = ''; }, 2000);
  }
}

// ── CSV export ────────────────────────────────────────────────────────────────

function downloadCsv(filename, headers, rows) {
  const escape = v => {
    const s = String(v ?? '');
    return (s.includes(',') || s.includes('"') || s.includes('\n')) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers, ...rows].map(row => row.map(escape).join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// ── Score charts ──────────────────────────────────────────────────────────────

function drawHistogram(canvas, values, bucketSize, color, label) {
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  if (!values.length) return;

  const min = 0;
  const max = Math.ceil(Math.max(...values) / bucketSize) * bucketSize;
  const buckets = [];
  for (let b = min; b < max; b += bucketSize) {
    buckets.push({ label: b + '–' + (b + bucketSize), count: values.filter(v => v >= b && v < b + bucketSize).length });
  }
  if (!buckets.length) return;

  const PAD = { top: 12, right: 10, bottom: 28, left: 28 };
  const maxCount = Math.max(...buckets.map(b => b.count), 1);
  const bw = (W - PAD.left - PAD.right) / buckets.length;

  // Bars
  buckets.forEach((b, i) => {
    const bh = (b.count / maxCount) * (H - PAD.top - PAD.bottom);
    const x = PAD.left + i * bw + 2;
    const y = H - PAD.bottom - bh;
    ctx.fillStyle = color + '33';
    ctx.fillRect(x, y, bw - 4, bh);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, bw - 4, bh);
    // Count label
    if (b.count > 0) {
      ctx.fillStyle = color;
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(b.count, x + (bw - 4) / 2, y - 3);
    }
    // X label
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    const lbl = String(b.label.split('–')[0]);
    ctx.fillText(lbl, x + (bw - 4) / 2, H - PAD.bottom + 12);
  });

  // Axis
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD.left, PAD.top); ctx.lineTo(PAD.left, H - PAD.bottom);
  ctx.lineTo(W - PAD.right, H - PAD.bottom);
  ctx.stroke();
}

// ── Scores ───────────────────────────────────────────────────────────────────

function scoreBadge(game) {
  return { typing: 'badge-typing', cps: 'badge-cps', clicker: 'badge-clicker' }[game] || 'badge-other';
}

function scoreSummary(game, payload) {
  if (!payload) return '—';
  if (game === 'typing')  return `${payload.wpm} WPM · ${payload.accuracy}% acc`;
  if (game === 'cps') {
    const best = Object.entries(payload).reduce((a, b) => b[1] > a[1] ? b : a, ['', 0]);
    return best[0] ? `${best[1]} CPS (${best[0].slice(1)}s)` : '—';
  }
  if (game === 'clicker') return `${Number(payload.score).toLocaleString()} cookies`;
  return JSON.stringify(payload).slice(0, 60);
}

async function loadScores() {
  const el = document.getElementById('tab-scores');
  const { data, error } = await sb.from('scores').select('*').order('game').limit(500);
  if (error) { el.innerHTML = `<p class="muted">Error: ${error.message}</p>`; return; }
  if (!data.length) { el.innerHTML = '<p class="muted">No scores yet.</p>'; return; }

  // ── Distribution charts ───────────────────────────────────────────────────
  const typingWpms = data.filter(r => r.game === 'typing' && r.payload?.wpm).map(r => r.payload.wpm);
  const cpsBests   = data.filter(r => r.game === 'cps' && r.payload).map(r => Math.max(...Object.values(r.payload), 0)).filter(v => v > 0);

  let chartsHtml = '';
  if (typingWpms.length || cpsBests.length) {
    const typingChart = typingWpms.length
      ? `<div class="chart-block">
          <div class="chart-label">TYPING WPM · ${typingWpms.length} players · avg ${Math.round(typingWpms.reduce((a,b)=>a+b,0)/typingWpms.length)} WPM</div>
          <canvas id="chart-typing" width="460" height="110"></canvas>
        </div>` : '';
    const cpsChart = cpsBests.length
      ? `<div class="chart-block">
          <div class="chart-label">CPS BEST · ${cpsBests.length} players · avg ${(cpsBests.reduce((a,b)=>a+b,0)/cpsBests.length).toFixed(1)} CPS</div>
          <canvas id="chart-cps" width="460" height="110"></canvas>
        </div>` : '';
    chartsHtml = `<div class="charts-row">${typingChart}${cpsChart}</div>`;
  }

  const rows = data.map(r => {
    const u = userMap[r.player_id];
    return `
    <tr id="sr-${r.player_id}-${r.game}">
      <td>${u?.email ? _esc(u.email) : `<span class="mono">${r.player_id}</span>`}</td>
      <td><span class="badge ${scoreBadge(r.game)}">${_esc(r.game)}</span></td>
      <td>${_esc(scoreSummary(r.game, r.payload))}</td>
      <td><button class="btn-del" onclick="deleteScore('${r.player_id}','${r.game}',this)">del</button></td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    ${chartsHtml}
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">SCORES</span>
        <span class="table-count">${data.length} rows</span>
        <button class="btn-csv" onclick="exportScoresCsv()">⬇ CSV</button>
      </div>
      <table class="data-table">
        <thead><tr><th>Player</th><th>Game</th><th>Score</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;

  // Draw charts after DOM is ready
  requestAnimationFrame(() => {
    if (typingWpms.length) {
      const c = document.getElementById('chart-typing');
      if (c) drawHistogram(c, typingWpms, 10, '#818cf8', 'WPM');
    }
    if (cpsBests.length) {
      const c = document.getElementById('chart-cps');
      if (c) drawHistogram(c, cpsBests, 1, '#34d399', 'CPS');
    }
  });

  // Store for CSV export
  el._scoreData = data;
}

function exportScoresCsv() {
  const data = document.getElementById('tab-scores')._scoreData || [];
  downloadCsv('scores.csv',
    ['Email', 'Game', 'Score', 'Player ID'],
    data.map(r => {
      const u = userMap[r.player_id];
      return [u?.email || r.player_id, r.game, scoreSummary(r.game, r.payload), r.player_id];
    })
  );
}

async function deleteScore(playerId, game, btn) {
  if (!confirm(`Delete ${game} score for this player?`)) return;
  btn.disabled = true;
  const { error } = await sb.from('scores').delete().eq('player_id', playerId).eq('game', game);
  if (error) { alert(error.message); btn.disabled = false; return; }
  document.getElementById(`sr-${playerId}-${game}`)?.remove();
}

// ── CTF Progress ─────────────────────────────────────────────────────────────

async function loadCtf() {
  const el = document.getElementById('tab-ctf');
  const { data, error } = await sb.from('ctf_progress').select('*').order('player_id').limit(500);
  if (error) { el.innerHTML = `<p class="muted">Error: ${error.message}</p>`; return; }
  if (!data.length) { el.innerHTML = '<p class="muted">No CTF progress yet.</p>'; return; }

  const grouped = {};
  data.forEach(r => {
    if (!grouped[r.player_id]) grouped[r.player_id] = [];
    grouped[r.player_id].push(r.level);
  });

  const rows = Object.entries(grouped).map(([pid, levels]) => {
    const u = userMap[pid];
    return `
    <tr>
      <td>${u?.email ? _esc(u.email) : `<span class="mono">${pid}</span>`}</td>
      <td>${levels.sort((a,b) => a-b).join(', ')}</td>
      <td>${levels.length}</td>
      <td><button class="btn-del" onclick="deleteCtf('${pid}',this)">del all</button></td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">CTF PROGRESS</span>
        <span class="table-count">${Object.keys(grouped).length} players · ${data.length} rows</span>
      </div>
      <table class="data-table">
        <thead><tr><th>Player</th><th>Levels Solved</th><th>Count</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

// ── All Chats ─────────────────────────────────────────────────────────────────

async function loadAllChats() {
  const el = document.getElementById('tab-allchats');
  const { data, error } = await sb.rpc('get_all_conversations');
  if (error) { el.innerHTML = `<p class="muted">Error: ${_esc(error.message)}</p>`; return; }
  if (!data || !data.length) { el.innerHTML = '<p class="muted">No conversations yet.</p>'; return; }

  const rows = data.map(c => {
    const isMain = c.type === 'main';
    const label = isMain ? 'Main Chat' : (c.name || c.member_names?.join(', ') || 'Private');
    const preview = c.last_message ? _esc(c.last_message.slice(0, 60)) : '—';
    const time = c.last_message_at ? new Date(c.last_message_at).toLocaleString() : '—';
    return `<tr>
      <td>${isMain ? '<span class="badge badge-typing">MAIN</span>' : '<span class="badge badge-other">DM</span>'}</td>
      <td>${_esc(label)}</td>
      <td style="color:#475569;font-size:11px">${preview}</td>
      <td style="color:#475569;font-size:11px">${time}</td>
      <td style="display:flex;gap:6px">
        <button class="btn-save" onclick="viewChat('${c.conversation_id}','${_esc(label)}')">view</button>
        ${c.type !== 'main' ? `<button class="btn-del" onclick="deleteConv('${c.conversation_id}',this)">del</button>` : ''}
      </td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header"><span class="table-title">ALL CHATS</span><span class="table-count">${data.length} conversations</span></div>
      <table class="data-table">
        <thead><tr><th>Type</th><th>Members</th><th>Last Message</th><th>Time</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div id="chat-viewer" style="display:none;margin-top:16px">
      <div class="table-wrap">
        <div class="table-header">
          <span class="table-title" id="cv-title">Messages</span>
          <span style="cursor:pointer;color:#64748b;font-size:11px" onclick="document.getElementById('chat-viewer').style.display='none'">✕ close</span>
        </div>
        <div id="cv-messages" style="padding:12px 16px;max-height:400px;overflow-y:auto"></div>
      </div>
    </div>`;
}

async function deleteConv(convId, btn) {
  if (!confirm('Delete this entire conversation and all its messages?')) return;
  btn.disabled = true;
  const { error } = await sb.rpc('delete_conversation', { conv_id: convId });
  if (error) { alert(error.message); btn.disabled = false; return; }
  btn.closest('tr')?.remove();
  document.getElementById('chat-viewer').style.display = 'none';
}

async function viewChat(convId, label) {
  const viewer = document.getElementById('chat-viewer');
  const msgs = document.getElementById('cv-messages');
  document.getElementById('cv-title').textContent = label;
  msgs.innerHTML = '<p class="muted">Loading…</p>';
  viewer.style.display = 'block';
  viewer.scrollIntoView({ behavior: 'smooth' });

  const { data } = await sb.rpc('get_conversation_messages', { conv_id: convId });
  if (!data || !data.length) { msgs.innerHTML = '<p class="muted">No messages.</p>'; return; }

  msgs.innerHTML = data.map(m => {
    if (m.deleted) return `<div style="padding:4px 0;color:#334155;font-style:italic;font-size:12px">[deleted]</div>`;
    const time = new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `<div style="padding:4px 0;font-size:12px">
      <span style="color:#64748b;font-size:10px">${time}</span>
      <span style="color:#94a3b8;font-weight:600;margin:0 6px">${_esc(m.sender_name)}</span>
      <span style="color:#e5e7eb">${_esc(m.content)}</span>
    </div>`;
  }).join('');
}

// ── Blacklist ────────────────────────────────────────────────────────────────

async function loadBlacklist() {
  const el = document.getElementById('tab-blacklist');
  const { data, error } = await sb.from('blacklist').select('*').order('created_at', { ascending: false });
  if (error) { el.innerHTML = `<p class="muted">Error: ${_esc(error.message)}</p>`; return; }

  const rows = (data || []).map(r => `
    <tr id="bl-${btoa(r.email)}">
      <td>${_esc(r.email)}</td>
      <td style="color:#475569;font-size:11px">${new Date(r.created_at).toLocaleString()}</td>
      <td><button class="btn-del" onclick="removeBlacklist('${_esc(r.email)}',this)">remove</button></td>
    </tr>`).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">BLACKLIST</span>
        <span class="table-count">${(data||[]).length} entries</span>
      </div>
      <div style="padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.05);display:flex;gap:8px">
        <input id="bl-input" type="text" placeholder="email@student.hci.edu.sg"
          style="flex:1;background:#0f172a;border:1px solid rgba(255,255,255,0.08);border-radius:6px;color:#e5e7eb;font-family:'JetBrains Mono',monospace;font-size:12px;padding:6px 10px;outline:none"
          onkeydown="if(event.key==='Enter')addBlacklist()" />
        <button class="btn-save" onclick="addBlacklist()">ban</button>
        <span id="bl-st" class="save-st"></span>
      </div>
      <table class="data-table">
        <thead><tr><th>Email</th><th>Banned At</th><th></th></tr></thead>
        <tbody id="bl-body">${rows || '<tr><td colspan="3" class="muted">No banned users.</td></tr>'}</tbody>
      </table>
    </div>`;
}

async function addBlacklist() {
  const input = document.getElementById('bl-input');
  const st = document.getElementById('bl-st');
  const email = input.value.trim().toLowerCase();
  if (!email) return;
  st.textContent = 'banning…'; st.className = 'save-st';
  const { error } = await sb.from('blacklist').insert({ email });
  if (error) {
    st.textContent = error.message.includes('duplicate') ? 'Already banned.' : error.message;
    st.className = 'save-st err';
  } else {
    input.value = '';
    st.textContent = 'banned!'; st.className = 'save-st';
    setTimeout(() => { st.textContent = ''; }, 2000);
    loadBlacklist();
  }
}

async function removeBlacklist(email, btn) {
  if (!confirm(`Remove ${email} from blacklist?`)) return;
  btn.disabled = true;
  const { error } = await sb.from('blacklist').delete().eq('email', email);
  if (error) { alert(error.message); btn.disabled = false; return; }
  document.getElementById('bl-' + btoa(email))?.remove();
}

// ── Security Flags ───────────────────────────────────────────────────────────

async function loadFlags() {
  const el = document.getElementById('tab-flags');
  const { data, error } = await sb.from('security_flags').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) { el.innerHTML = `<p class="muted">Error: ${_esc(error.message)}</p>`; return; }
  if (!data || !data.length) { el.innerHTML = '<p class="muted">No security flags.</p>'; return; }

  const rows = data.map(f => {
    const badge = f.type === 'brute_force'
      ? '<span class="badge" style="background:rgba(239,68,68,0.15);color:#f87171">BRUTE FORCE</span>'
      : '<span class="badge" style="background:rgba(245,158,11,0.15);color:#fbbf24">SESSION CONFLICT</span>';
    const detail = f.details ? _esc(JSON.stringify(f.details)) : '—';
    const time = new Date(f.created_at).toLocaleString();
    return `
    <tr id="fl-${_esc(f.id)}">
      <td>${_esc(f.email)}</td>
      <td>${badge}</td>
      <td style="font-size:10px;color:#475569">${detail}</td>
      <td style="font-size:11px;color:#475569">${time}</td>
      <td style="display:flex;gap:6px">
        <button class="btn-save" onclick="banFromFlag('${_esc(f.email)}', '${_esc(f.id)}', this)">ban</button>
        <button class="btn-del" onclick="dismissFlag('${_esc(f.id)}', this)">dismiss</button>
      </td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">SECURITY FLAGS</span>
        <span class="table-count">${data.length} entries</span>
      </div>
      <table class="data-table">
        <thead><tr><th>Email</th><th>Type</th><th>Details</th><th>Time</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

async function banFromFlag(email, flagId, btn) {
  btn.disabled = true;
  const { error } = await sb.from('blacklist').insert({ email });
  if (error && !error.message.includes('duplicate')) { alert(error.message); btn.disabled = false; return; }
  await sb.from('security_flags').delete().eq('id', flagId);
  document.getElementById('fl-' + flagId)?.remove();
  loadBlacklist();
}

async function dismissFlag(flagId, btn) {
  btn.disabled = true;
  await sb.from('security_flags').delete().eq('id', flagId);
  document.getElementById('fl-' + flagId)?.remove();
}

// ── Live Sessions ────────────────────────────────────────────────────────────

async function loadSessions() {
  const el = document.getElementById('tab-sessions');
  const { data, error } = await sb.rpc('get_live_sessions');
  if (error) { el.innerHTML = `<p class="muted">Error: ${_esc(error.message)}</p>`; return; }
  if (!data || !data.length) { el.innerHTML = '<p class="muted">No active sessions.</p>'; return; }

  // Fetch fresh last_seen directly from users table (heartbeat updates this every 30s)
  const userIds = data.map(s => s.user_id).filter(Boolean);
  const { data: freshUsers } = await sb.from('users').select('id, last_seen').in('id', userIds);
  const freshLastSeen = {};
  (freshUsers || []).forEach(u => { freshLastSeen[u.id] = u.last_seen; });

  const now = new Date();
  const rows = data.map(s => {
    const realName = nameMap[s.email];
    const lastSeenTs = freshLastSeen[s.user_id] || s.last_seen;
    const secsAgo = Math.floor((now - new Date(lastSeenTs)) / 1000);
    const ago = secsAgo < 60 ? 'just now'
      : secsAgo < 3600   ? `${Math.floor(secsAgo / 60)}m ago`
      : secsAgo < 86400  ? `${Math.floor(secsAgo / 3600)}h ago`
      : `${Math.floor(secsAgo / 86400)}d ago`;
    const minsAgo = Math.floor(secsAgo / 60);
    const started = new Date(s.session_start).toLocaleString();
    return `
    <tr>
      <td>${_esc(s.email) || '—'}</td>
      <td>${realName ? `<span style="color:#86efac;font-weight:600">${_esc(realName)}</span>` : '<span style="color:#475569">—</span>'}</td>
      <td>${s.display_name ? _esc(s.display_name) : '<span style="color:#475569">—</span>'}</td>
      <td><span class="badge badge-${_esc(s.role)}">${_esc(s.role)}</span></td>
      <td style="color:${minsAgo < 5 ? '#34d399' : '#94a3b8'}">${ago}</td>
      <td style="color:#475569;font-size:11px">${started}</td>
      <td class="mono">${_esc(s.user_id)}</td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">LIVE SESSIONS</span>
        <span class="table-count">${data.length} active · refreshes every 15s</span>
      </div>
      <table class="data-table">
        <thead><tr><th>Email</th><th>Real Name</th><th>Display Name</th><th>Role</th><th>Last Seen</th><th>Session Start</th><th>ID</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

async function loadPastSessions() {
  const el = document.getElementById('tab-pastsessions');
  const { data, error } = await sb.rpc('get_past_sessions');
  if (error) { el.innerHTML = `<p class="muted">Error: ${_esc(error.message)}</p>`; return; }
  if (!data || !data.length) { el.innerHTML = '<p class="muted">No past sessions found.</p>'; return; }

  const rows = data.map(s => {
    const realName = nameMap[s.email];
    const started = new Date(s.session_start).toLocaleString();
    const lastAct = s.last_activity ? new Date(s.last_activity).toLocaleString() : '—';
    return `
    <tr>
      <td>${_esc(s.email) || '—'}</td>
      <td>${realName ? `<span style="color:#86efac;font-weight:600">${_esc(realName)}</span>` : '<span style="color:#475569">—</span>'}</td>
      <td>${s.display_name ? _esc(s.display_name) : '<span style="color:#475569">—</span>'}</td>
      <td><span class="badge badge-${_esc(s.role)}">${_esc(s.role)}</span></td>
      <td style="color:#475569;font-size:11px">${started}</td>
      <td style="color:#475569;font-size:11px">${lastAct}</td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">PAST SESSIONS</span>
        <span class="table-count">${data.length} sessions</span>
      </div>
      <table class="data-table">
        <thead><tr><th>Email</th><th>Real Name</th><th>Display Name</th><th>Role</th><th>Session Start</th><th>Last Activity</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

async function deleteCtf(playerId, btn) {
  const u = userMap[playerId];
  if (!confirm(`Delete ALL CTF progress for ${u?.email || playerId}?`)) return;
  btn.disabled = true;
  const { error } = await sb.from('ctf_progress').delete().eq('player_id', playerId);
  if (error) { alert(error.message); btn.disabled = false; return; }
  btn.closest('tr')?.remove();
}

// ── Emails ───────────────────────────────────────────────────────────────────

// ── Site Toggles ─────────────────────────────────────────────────────────────

async function loadSiteToggles() {
  const { data } = await sb.from('site_settings').select('key, value');
  (data || []).forEach(r => _applySetting(r.key, r.value));
}

function _applySetting(key, value) {
  if (key === 'rickroll_url') {
    const input = document.getElementById('rickroll-url-input');
    if (input) input.value = value || '';
    return;
  }
  const enabled = value === 'true';
  const btnMap = {
    pw_reset_enabled: 'toggle-pw-reset',
    rickroll_enabled: 'toggle-rickroll',
    games_force_block: 'toggle-games-block',
  };
  const btnId = btnMap[key];
  if (!btnId) return;
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.textContent = enabled ? 'enabled' : 'disabled';
  btn.style.background = enabled ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)';
  btn.style.borderColor = enabled ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)';
  btn.style.color = enabled ? '#22c55e' : '#ef4444';
  btn.dataset.value = value;
}

async function saveRickrollUrl() {
  const input = document.getElementById('rickroll-url-input');
  const status = document.getElementById('rickroll-url-status');
  const url = input.value.trim();
  if (!url) return;
  const { error } = await sb.from('site_settings').update({ value: url }).eq('key', 'rickroll_url');
  if (error) { alert(error.message); return; }
  status.style.display = '';
  setTimeout(() => { status.style.display = 'none'; }, 2000);
}

async function toggleSetting(key, btn) {
  const newVal = btn.dataset.value === 'true' ? 'false' : 'true';
  const { error } = await sb.from('site_settings').update({ value: newVal }).eq('key', key);
  if (error) { alert(error.message); return; }
  _applySetting(key, newVal);
}

// ── Emails ───────────────────────────────────────────────────────────────────

// ── Feedback ──────────────────────────────────────────────────────────────────
async function loadFeedback() {
  const el = document.getElementById('tab-feedback');
  const { data, error } = await sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) { el.innerHTML = `<p class="muted">Error: ${_esc(error.message)}</p>`; return; }
  if (!data || !data.length) { el.innerHTML = '<p class="muted">No feedback yet.</p>'; return; }

  const rows = data.map(r => {
    const time = new Date(r.created_at).toLocaleString();
    const msg = _esc(r.message).replace(/\n/g, '<br>');
    return `<tr>
      <td style="white-space:nowrap;color:#94a3b8">${_esc(r.display_name || '—')}</td>
      <td style="color:#475569;font-size:11px">${_esc(r.user_email || '—')}</td>
      <td style="max-width:500px;line-height:1.6">${msg}</td>
      <td style="color:#475569;font-size:11px;white-space:nowrap">${time}</td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">FEEDBACK</span>
        <span class="table-count">${data.length} entries</span>
        <button class="btn-csv" onclick="exportFeedbackCsv()">⬇ CSV</button>
      </div>
      <table class="data-table">
        <thead><tr><th>Name</th><th>Email</th><th>Message</th><th>Time</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;

  el._feedbackData = data;
}

function exportFeedbackCsv() {
  const data = document.getElementById('tab-feedback')._feedbackData || [];
  downloadCsv('feedback.csv',
    ['Name', 'Email', 'Message', 'Time'],
    data.map(r => [
      r.display_name || '',
      r.user_email || '',
      r.message || '',
      r.created_at ? new Date(r.created_at).toLocaleString() : ''
    ])
  );
}

async function loadEmails() {
  const el = document.getElementById('tab-emails');
  const { data, error } = await sb.from('email_log').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) { el.innerHTML = `<p class="muted">Error: ${_esc(error.message)}</p>`; return; }
  if (!data.length) { el.innerHTML = '<p class="muted">No emails sent yet.</p>'; return; }

  const TYPE_COLORS = { chat_notify: '#00f5ff', pw_reset: '#f59e0b', signup_confirm: '#22c55e' };

  const rows = data.map(r => {
    const color = TYPE_COLORS[r.type] || '#64748b';
    const time = new Date(r.created_at).toLocaleString();
    return `<tr>
      <td style="color:${color};font-size:10px;letter-spacing:1px;white-space:nowrap">${_esc(r.type)}</td>
      <td>${_esc(r.to_email)}</td>
      <td style="color:#94a3b8">${_esc(r.subject || '—')}</td>
      <td style="color:#475569;font-size:11px;white-space:nowrap">${time}</td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <span class="table-title">EMAILS SENT</span>
        <span class="table-count">${data.length} rows</span>
      </div>
      <table class="data-table">
        <thead><tr><th>Type</th><th>To</th><th>Subject</th><th>Time</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}
