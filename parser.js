/**
 * app.js — UI controller for the Bank Statement Parser
 * Handles file upload, PDF text extraction, table rendering,
 * sorting/filtering, CSV/XLSX export, settings, and history.
 */

// ─── State ────────────────────────────────────────────────────────────────────
let rawText         = '';
let allTransactions = [];
let sortKey         = '';
let sortDir         = 1;
let parseHistory    = JSON.parse(localStorage.getItem('parseHistory') || '[]');

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const dropZone    = document.getElementById('drop-zone');
const fileInput   = document.getElementById('file-input');
const fileStatus  = document.getElementById('file-status');
const controlCard = document.getElementById('controls-card');

// ─── Theme ────────────────────────────────────────────────────────────────────
function applyTheme(theme) {
  if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = prefersDark ? 'dark' : 'light';
  } else {
    document.documentElement.dataset.theme = theme;
  }
  localStorage.setItem('theme', theme);
}

// ─── Navigation ───────────────────────────────────────────────────────────────
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', e => {
    e.preventDefault();
    const sec = item.dataset.section;
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    item.classList.add('active');
    document.getElementById(`section-${sec}`).classList.add('active');
    if (sec === 'history') renderHistory();
  });
});

// ─── File drag & drop ─────────────────────────────────────────────────────────
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  handleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => handleFile(fileInput.files[0]));

async function handleFile(file) {
  if (!file) return;
  fileStatus.className = 'file-status';
  fileStatus.innerHTML = '<span class="spinner"></span> Reading file...';
  fileStatus.classList.remove('hidden');

  const ext = file.name.split('.').pop().toLowerCase();

  try {
    if (ext === 'pdf') {
      fileStatus.innerHTML = '<span class="spinner"></span> Extracting text from PDF...';
      rawText = await extractPDFText(file);
    } else {
      rawText = await file.text();
    }
  } catch (err) {
    fileStatus.innerHTML = `<i class="ti ti-alert-circle" style="color:var(--danger)"></i> Error reading file: ${err.message}`;
    return;
  }

  document.getElementById('raw-display').textContent = rawText || '(no text found)';
  fileStatus.innerHTML = `<i class="ti ti-check" style="color:var(--success)"></i>
    Loaded <strong>${file.name}</strong> — ${(file.size / 1024).toFixed(1)} KB,
    ${rawText.split('\n').length} lines`;

  controlCard.classList.remove('hidden');
  loadSettingsIntoControls();
}

// ─── PDF extraction (pdf.js) ──────────────────────────────────────────────────
async function extractPDFText(file) {
  return new Promise((resolve, reject) => {
    // pdf.js is loaded via <script> in index.html
    const pdfjsLib = window['pdfjs-dist/build/pdf'];
    if (!pdfjsLib) { reject(new Error('PDF.js not loaded')); return; }

    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const reader = new FileReader();
    reader.onload = async e => {
      try {
        const pdf = await pdfjsLib.getDocument({ data: e.target.result }).promise;
        let text = '';
        for (let i = 1; i <= pdf.numPages; i++) {
          const page    = await pdf.getPage(i);
          const content = await page.getTextContent();
          // Reconstruct lines by grouping items with similar Y coords
          const items = content.items;
          const lines = {};
          for (const item of items) {
            const y = Math.round(item.transform[5]);
            if (!lines[y]) lines[y] = [];
            lines[y].push(item.str);
          }
          const sorted = Object.keys(lines).sort((a, b) => b - a);
          text += sorted.map(k => lines[k].join(' ')).join('\n') + '\n';
        }
        resolve(text);
      } catch (err) { reject(err); }
    };
    reader.onerror = () => reject(new Error('File read failed'));
    reader.readAsArrayBuffer(file);
  });
}

// ─── Parse ────────────────────────────────────────────────────────────────────
function parseTransactions() {
  if (!rawText) return;

  const opts = {
    dateFormat: document.getElementById('date-format').value,
    currency:   document.getElementById('currency').value,
    separator:  document.getElementById('separator').value,
    minCols:    parseInt(document.getElementById('min-cols').value),
  };

  allTransactions = Parser.parse(rawText, opts);

  // Save to history
  const entry = {
    ts:       Date.now(),
    dateStr:  new Date().toLocaleString(),
    count:    allTransactions.length,
    opts,
  };
  parseHistory.unshift(entry);
  parseHistory = parseHistory.slice(0, 20);
  localStorage.setItem('parseHistory', JSON.stringify(parseHistory));

  renderStats(opts.currency);
  renderTable();

  document.getElementById('results-section').classList.remove('hidden');
  document.getElementById('empty-state').classList.add('hidden');

  showToast(`Found ${allTransactions.length} transactions`);
}

// ─── Stats ────────────────────────────────────────────────────────────────────
function renderStats(currency) {
  currency = currency ?? document.getElementById('currency').value;
  const s   = Parser.stats(allTransactions);
  const fmt = n => currency + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  document.getElementById('stats-row').innerHTML = `
    <div class="stat-card"><div class="stat-label">Total rows</div><div class="stat-val">${s.count}</div></div>
    <div class="stat-card"><div class="stat-label">Total credits</div><div class="stat-val positive">${fmt(s.totalIn)}</div></div>
    <div class="stat-card"><div class="stat-label">Total debits</div><div class="stat-val negative">${fmt(s.totalOut)}</div></div>
    <div class="stat-card"><div class="stat-label">Net</div><div class="stat-val ${s.net >= 0 ? 'positive' : 'negative'}">${fmt(s.net)}</div></div>
  `;
}

// ─── Table rendering ──────────────────────────────────────────────────────────
function renderTable() {
  const search     = document.getElementById('search-input').value.toLowerCase();
  const typeFilter = document.getElementById('type-filter').value;
  const currency   = document.getElementById('currency').value;

  let filtered = allTransactions.filter(t => {
    if (search && !t.description.toLowerCase().includes(search) && !t.date.includes(search)) return false;
    if (typeFilter !== 'all' && t.type !== typeFilter) return false;
    return true;
  });

  if (sortKey) {
    filtered.sort((a, b) => {
      const va = a[sortKey], vb = b[sortKey];
      if (typeof va === 'string') return va.localeCompare(vb) * sortDir;
      return ((va ?? 0) - (vb ?? 0)) * sortDir;
    });
  }

  const fmt = n => n !== null && n !== undefined
    ? currency + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—';

  const body = document.getElementById('txn-body');
  if (filtered.length === 0) {
    body.innerHTML = `<tr><td colspan="5" class="empty-state" style="padding:2rem;text-align:center;color:var(--text-faint);">No transactions match your filter</td></tr>`;
  } else {
    body.innerHTML = filtered.map((t, i) => `
      <tr>
        <td style="color:var(--text-faint)">${i + 1}. ${t.date}</td>
        <td title="${escHtml(t.description)}">${escHtml(t.description)}</td>
        <td><span class="pill ${t.type === 'credit' ? 'pill-cr' : 'pill-dr'}">${t.type}</span></td>
        <td class="${t.type === 'credit' ? 'amount-pos' : 'amount-neg'}">${fmt(t.amount)}</td>
        <td style="color:var(--text-muted)">${fmt(t.balance)}</td>
      </tr>
    `).join('');
  }

  document.getElementById('row-count').textContent =
    `Showing ${filtered.length} of ${allTransactions.length} transactions`;
}

function sortBy(key) {
  if (sortKey === key) sortDir *= -1;
  else { sortKey = key; sortDir = 1; }
  renderTable();
}

// ─── Exports ──────────────────────────────────────────────────────────────────
function exportCSV() {
  const csv  = Parser.toCSV(allTransactions);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(URL.createObjectURL(blob), 'bank_statement.csv');
  showToast('CSV exported');
}

function exportXLSX() {
  // Build a simple XLSX using SheetJS if available, otherwise fall back to CSV
  if (typeof XLSX !== 'undefined') {
    const ws = XLSX.utils.json_to_sheet(allTransactions.map(t => ({
      Date:        t.date,
      Description: t.description,
      Type:        t.type,
      Amount:      t.amount,
      Balance:     t.balance ?? '',
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Bank Statement');
    XLSX.writeFile(wb, 'bank_statement.xlsx');
    showToast('XLSX exported');
  } else {
    // SheetJS not loaded — load it on demand
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    script.onload = exportXLSX;
    document.head.appendChild(script);
  }
}

function copyTable() {
  const rows = [['Date', 'Description', 'Type', 'Amount', 'Balance']];
  allTransactions.forEach(t => rows.push([t.date, t.description, t.type, t.amount, t.balance ?? '']));
  navigator.clipboard.writeText(rows.map(r => r.join('\t')).join('\n'))
    .then(() => showToast('Table copied to clipboard'));
}

function triggerDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ─── Tabs ─────────────────────────────────────────────────────────────────────
function switchTab(tab) {
  document.querySelectorAll('.tab').forEach((t, i) => {
    t.classList.toggle('active', (tab === 'parsed' && i === 0) || (tab === 'raw' && i === 1));
  });
  document.getElementById('tab-parsed').classList.toggle('hidden', tab !== 'parsed');
  document.getElementById('tab-raw').classList.toggle('hidden', tab !== 'raw');
}

// ─── History ──────────────────────────────────────────────────────────────────
function renderHistory() {
  const list = document.getElementById('history-list');
  if (parseHistory.length === 0) {
    list.innerHTML = `<div class="empty-state"><i class="ti ti-history-off"></i><p>No parse history yet.</p></div>`;
    return;
  }
  list.innerHTML = parseHistory.map(h => `
    <div class="history-item">
      <i class="ti ti-file-text"></i>
      <div class="history-meta">
        <div class="history-name">${h.count} transactions parsed</div>
        <div class="history-sub">${h.dateStr} — ${h.opts.currency}${h.opts.dateFormat}</div>
      </div>
    </div>
  `).join('');
}

// ─── Settings ─────────────────────────────────────────────────────────────────
function saveSettings() {
  const s = {
    dateFormat: document.getElementById('s-date-format').value,
    currency:   document.getElementById('s-currency').value,
    theme:      document.getElementById('s-theme').value,
  };
  localStorage.setItem('settings', JSON.stringify(s));
  applyTheme(s.theme);
  showToast('Settings saved');
}

function loadSettingsIntoControls() {
  const s = JSON.parse(localStorage.getItem('settings') || '{}');
  if (s.dateFormat) document.getElementById('date-format').value = s.dateFormat;
  if (s.currency)   document.getElementById('currency').value   = s.currency;
}

function initSettings() {
  const s = JSON.parse(localStorage.getItem('settings') || '{}');
  if (s.dateFormat) document.getElementById('s-date-format').value = s.dateFormat;
  if (s.currency)   document.getElementById('s-currency').value   = s.currency;
  if (s.theme)      document.getElementById('s-theme').value      = s.theme;
  applyTheme(s.theme || 'light');
}

// ─── Toast ────────────────────────────────────────────────────────────────────
function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 2500);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function escHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ─── Init ─────────────────────────────────────────────────────────────────────
initSettings();
