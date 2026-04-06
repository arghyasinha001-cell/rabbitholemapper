// sidepanel.js — All UI logic for the side panel (Ollama edition)

const PALETTE = [
  '#a78bfa','#38bdf8','#fb7185','#34d399',
  '#fbbf24','#e879f9','#4ade80','#f97316',
  '#06b6d4','#a3e635'
];

const OLLAMA_URL = 'http://localhost:11434';
const DEFAULT_MODEL = 'phi3';

// ── State ──────────────────────────────────────────────────────────────────
let currentSession = null;
let currentMapData = null;
let activeView = 'tracking';
let selectedModel = DEFAULT_MODEL;

// ── Init ───────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await loadCurrentSession();
  bindEvents();

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SESSION_UPDATED') {
      currentSession = msg.session;
      renderVisits();
    }
  });
});

// ── Settings ───────────────────────────────────────────────────────────────
async function loadSettings() {
  const data = await chrome.storage.local.get(['ollamaModel']);
  selectedModel = data.ollamaModel || DEFAULT_MODEL;
  const sel = document.getElementById('model-select');
  if (sel) sel.value = selectedModel;
}

async function saveSettings() {
  const sel = document.getElementById('model-select');
  selectedModel = sel?.value || DEFAULT_MODEL;
  await chrome.storage.local.set({ ollamaModel: selectedModel });
  const status = document.getElementById('key-status');
  status.textContent = `✓ Model set to ${selectedModel}`;
  status.className = 'key-status ok';
}

async function checkOllama() {
  const statusEl = document.getElementById('ollama-status');
  statusEl.textContent = 'Checking...';
  statusEl.className = 'key-status';
  try {
    const resp = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const models = (data.models || []).map(m => m.name.split(':')[0]);
    if (models.length === 0) {
      statusEl.textContent = '✓ Ollama running — no models pulled yet. Run: ollama pull phi3';
      statusEl.className = 'key-status err';
    } else {
      statusEl.textContent = `✓ Connected — models: ${models.join(', ')}`;
      statusEl.className = 'key-status ok';
    }
  } catch (e) {
    statusEl.textContent = '✗ Cannot reach Ollama. Try: OLLAMA_ORIGINS=* ollama serve';
    statusEl.className = 'key-status err';
  }
}

// ── Data ───────────────────────────────────────────────────────────────────
async function loadCurrentSession() {
  const resp = await chrome.runtime.sendMessage({ type: 'GET_CURRENT_SESSION' });
  currentSession = resp.session;
  renderVisits();
}

// ── Render visits ──────────────────────────────────────────────────────────
function renderVisits() {
  const visits = currentSession?.visits || [];
  const countEl = document.getElementById('count-num');
  const hintEl = document.getElementById('visit-hint');
  const listEl = document.getElementById('visits-list');
  const analyzeBtn = document.getElementById('btn-analyze');

  countEl.textContent = visits.length;
  hintEl.textContent = visits.length < 3 ? `· need ${3 - visits.length} more to map` : '· ready to map!';
  hintEl.style.color = visits.length >= 3 ? 'var(--accent4)' : 'var(--muted)';

  analyzeBtn.disabled = visits.length < 3;
  document.getElementById('btn-map').disabled = visits.length < 3;

  if (visits.length === 0) {
    listEl.innerHTML = '';
    listEl.appendChild(createEmptyState());
    return;
  }

  listEl.innerHTML = visits.map((v, i) => buildVisitItem(v, i)).join('');

  listEl.querySelectorAll('.visit-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeVisit(parseInt(btn.dataset.index));
    });
  });
}

function createEmptyState() {
  const d = document.createElement('div');
  d.className = 'empty-state';
  d.innerHTML = `
    <div class="empty-icon">○</div>
    <div class="empty-title">Start browsing</div>
    <div class="empty-desc">Every page you visit will appear here. Go down a rabbit hole and come back to map it.</div>
  `;
  return d;
}

function buildVisitItem(visit, index) {
  const domain = getDomain(visit.url);
  const faviconEl = visit.favicon
    ? `<img class="visit-favicon" src="${esc(visit.favicon)}" onerror="this.style.display='none'" />`
    : `<div class="visit-favicon-fallback">${domain.charAt(0).toUpperCase()}</div>`;

  return `
    <div class="visit-item">
      ${faviconEl}
      <div class="visit-info">
        <div class="visit-title">${esc(visit.title || 'Untitled')}</div>
        <div class="visit-url">${esc(domain)}</div>
      </div>
      <button class="visit-remove" data-index="${index}" title="Remove">x</button>
    </div>
  `;
}

async function removeVisit(index) {
  if (!currentSession) return;
  currentSession.visits.splice(index, 1);
  currentSession.updatedAt = Date.now();
  await chrome.storage.local.set({ currentSession });
  renderVisits();
}

// ── Analyze with Ollama ────────────────────────────────────────────────────
async function analyzeSession() {
  const visits = currentSession?.visits || [];
  if (visits.length < 3) return;

  showView('loading');
  setLoadingMsg('Connecting to Ollama...');

  const linkSummaries = visits.map((v, i) =>
    `ID: t${i + 1} | Domain: ${getDomain(v.url)} | Title: ${v.title}`
  ).join('\n');

  // Highly optimized prompt for small models
  const prompt = `You are a data extraction AI. Map the following browsing session into a strict JSON structure.
  
Browsing Session:
${linkSummaries}

Required JSON Output Structure:
{
  "session_name": "A 3-word poetic name for this session",
  "summary": "A 2-paragraph summary of how these topics relate to each other.",
  "topics": [
    {
      "id": "t1",
      "name": "Short Name",
      "description": "1 sentence description",
      "color": 1
    }
  ],
  "connections": [
    {
      "from": "t1",
      "to": "t2",
      "label": "short link phrase"
    }
  ],
  "next_steps": [
    {
      "title": "What to search next",
      "why": "1 sentence reason"
    }
  ]
}

Rule: Output ONLY valid JSON. Use color integers between 0 and 9. Create 1 topic per visited page.`;

  try {
    setLoadingMsg(`Thinking with ${selectedModel}...`);

    const resp = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: selectedModel,
        stream: false,
        format: "json", // THIS IS THE MAGIC BULLET FOR ZERO FAILURES
        options: { temperature: 0.1, num_predict: 2048 }, // LOW TEMPERATURE FOR STABILITY
        messages: [{ role: 'user', content: prompt }]
      }),
      signal: AbortSignal.timeout(120000)
    });

    if (!resp.ok) {
      const err = await resp.text();
      if (resp.status === 404) {
        throw new Error(`Model "${selectedModel}" not found. Run: ollama pull ${selectedModel}`);
      }
      throw new Error(`Ollama error ${resp.status}: ${err}`);
    }

    setLoadingMsg('Rendering your map...');

    const apiData = await resp.json();
    const raw = apiData.message?.content || '';

    // Robust parsing just in case it wraps it in markdown despite format flag
    const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
    
    let parsed;
    try { 
      parsed = JSON.parse(clean); 
    } catch { 
      throw new Error('Could not parse model response. Ensure you are using phi3 or mistral.'); 
    }

    currentMapData = parsed;

    if (parsed.session_name && currentSession) {
      currentSession.name = parsed.session_name;
    }

    showView('result');   // <--- SWAPPED: Make it visible first
    renderResult(parsed); // <--- SWAPPED: Draw the map second

  } catch (e) {
    showView('tracking');
    const msg = e.name === 'TimeoutError'
      ? 'Ollama timed out. Make sure it is running with permissions.'
      : e.message;
    alert('Error: ' + msg);
  }
}

function setLoadingMsg(msg) {
  const el = document.getElementById('loading-sub');
  if (el) el.textContent = msg;
}

// ── Render result ──────────────────────────────────────────────────────────
function renderResult(data) {
  const { topics = [], connections = [], summary = '', next_steps = [] } = data;

  drawMap(topics, connections);

  document.getElementById('summary-text').innerHTML =
    summary.split('\n').filter(p => p.trim())
      .map(p => `<p>${esc(p)}</p>`).join('');

  document.getElementById('topics-list').innerHTML = topics.map((t, i) => {
    const color = PALETTE[t.color ?? i % PALETTE.length];
    return `
      <div class="topic-item" style="border-left-color: ${color}">
        <div class="topic-item-name">${esc(t.name)}</div>
        <div class="topic-item-desc">${esc(t.description)}</div>
      </div>
    `;
  }).join('');

  document.getElementById('next-list').innerHTML = next_steps.map((n, i) => `
    <div class="next-item">
      <span class="next-num">${String(i + 1).padStart(2, '0')}</span>
      <div>
        <div class="next-title">${esc(n.title)}</div>
        <div class="next-why">${esc(n.why)}</div>
      </div>
    </div>
  `).join('');

  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelector('.tab[data-tab="summary"]').classList.add('active');
  document.getElementById('tab-summary').classList.add('active');
}

// ── Mind map canvas ────────────────────────────────────────────────────────
function drawMap(topics, connections) {
  const canvas = document.getElementById('map-canvas');
  const W = canvas.parentElement.clientWidth - 24;
  const H = Math.max(200, Math.min(320, topics.length * 40));
  canvas.width = W * 2;
  canvas.height = H * 2;
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';

  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = '#0b0b14';
  ctx.roundRect(0, 0, W, H, 8);
  ctx.fill();

  if (!topics.length) return;

  const cx = W / 2, cy = H / 2;
  const rx = Math.min(W * 0.36, 130);
  const ry = Math.min(H * 0.36, 100);

  const positions = {};
  topics.forEach((t, i) => {
    const angle = (i / topics.length) * Math.PI * 2 - Math.PI / 2;
    positions[t.id] = {
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle)
    };
  });

  connections.forEach(conn => {
    const from = positions[conn.from];
    const to = positions[conn.to];
    if (!from || !to) return;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    const cpx = (from.x + to.x) / 2 + (Math.random() - 0.5) * 20;
    const cpy = (from.y + to.y) / 2 + (Math.random() - 0.5) * 15;
    ctx.quadraticCurveTo(cpx, cpy, to.x, to.y);
    ctx.strokeStyle = 'rgba(167,139,250,0.15)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  });

  topics.forEach((t, i) => {
    const pos = positions[t.id];
    if (!pos) return;
    const color = PALETTE[t.color ?? i % PALETTE.length];

    const g = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, 20);
    g.addColorStop(0, color + '28');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = color + '18';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    const label = t.name.length > 16 ? t.name.substring(0, 14) + '...' : t.name;
    const dy = pos.y - cy;
    ctx.font = '9px "Space Mono", monospace';
    ctx.fillStyle = 'rgba(226,224,240,0.85)';
    ctx.textAlign = 'center';
    ctx.fillText(label, pos.x, pos.y + (dy >= 0 ? 18 : -10));
  });
}

// ── Session save ───────────────────────────────────────────────────────────
async function saveCurrentSession() {
  const name = currentSession?.name || 'Untitled session';
  await chrome.runtime.sendMessage({ type: 'SAVE_SESSION', name, mapData: currentMapData });
  currentMapData = null;
  await loadCurrentSession();
  showView('tracking');
}

// ── History ────────────────────────────────────────────────────────────────
async function loadHistory() {
  const resp = await chrome.runtime.sendMessage({ type: 'GET_ALL_SESSIONS' });
  const sessions = resp.sessions || [];
  const listEl = document.getElementById('history-list');

  if (sessions.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">o</div>
        <div class="empty-title">No saved sessions yet</div>
        <div class="empty-desc">Map a rabbit hole and save it to build your knowledge archive.</div>
      </div>
    `;
    return;
  }

  listEl.innerHTML = sessions.map(s => {
    const date = new Date(s.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
    const time = new Date(s.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `
      <div class="history-item" data-id="${s.id}">
        <div class="history-item-header">
          <div class="history-item-name">${esc(s.name || 'Unnamed session')}</div>
          <div class="history-item-meta">${date} · ${time}</div>
        </div>
        <div class="history-item-count">${s.visits.length} pages visited</div>
        ${s.mapped ? '<div class="history-item-badge">mapped</div>' : ''}
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.history-item').forEach(el => {
    el.addEventListener('click', () => {
      const session = sessions.find(s => s.id === el.dataset.id);
      if (session?.mapped && session.mapData) {
        currentMapData = session.mapData;
        showView('result');            // <--- SWAPPED
        renderResult(session.mapData); // <--- SWAPPED
      }
    });
  });
}

// ── Views ──────────────────────────────────────────────────────────────────
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + name)?.classList.add('active');
  activeView = name;
}

// ── Events ────────────────────────────────────────────────────────────────
function bindEvents() {
  document.getElementById('btn-analyze').addEventListener('click', analyzeSession);
  document.getElementById('btn-map').addEventListener('click', analyzeSession);

  document.getElementById('btn-clear').addEventListener('click', async () => {
    if (!confirm('Clear all tracked pages in this session?')) return;
    await chrome.runtime.sendMessage({ type: 'CLEAR_CURRENT' });
    await loadCurrentSession();
  });

  document.getElementById('btn-history').addEventListener('click', async () => {
    await loadHistory();
    showView('history');
  });

  document.getElementById('btn-settings').addEventListener('click', () => showView('settings'));
  document.getElementById('btn-back').addEventListener('click', () => showView('tracking'));
  document.getElementById('btn-back-history').addEventListener('click', () => showView('tracking'));
  document.getElementById('btn-back-settings').addEventListener('click', () => showView('tracking'));
  document.getElementById('btn-save-session').addEventListener('click', saveCurrentSession);

  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const name = tab.dataset.tab;
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('tab-' + name)?.classList.add('active');
    });
  });

  document.getElementById('btn-save-model')?.addEventListener('click', saveSettings);
  document.getElementById('btn-check-ollama')?.addEventListener('click', checkOllama);
}

// ── Helpers ───────────────────────────────────────────────────────────────
function getDomain(url) {
  try { return new URL(url).hostname.replace('www.', ''); }
  catch { return url; }
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}