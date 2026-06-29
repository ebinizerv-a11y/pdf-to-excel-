import './style.css';
import { parseStatement } from './core/parser.js';
import { transactionsToCsv } from './core/csv.js';
import { extractPdf } from './pdf/extractPdf.js';

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const CURRENCY = {
  INR: { symbol: '₹', locale: 'en-IN' },
  USD: { symbol: '$', locale: 'en-US' },
  GBP: { symbol: '£', locale: 'en-GB' },
  EUR: { symbol: '€', locale: 'de-DE' },
};

const state = {
  file: null,
  rawText: '',
  result: null,
  history: readJson('statement-parser-history', []),
  settings: readJson('statement-parser-settings', {}),
};

const elements = {
  dropZone: document.querySelector('#drop-zone'),
  fileInput: document.querySelector('#file-input'),
  chooseFile: document.querySelector('#choose-file'),
  loadSample: document.querySelector('#load-sample'),
  fileStatus: document.querySelector('#file-status'),
  controls: document.querySelector('#controls-panel'),
  parseButton: document.querySelector('#parse-button'),
  results: document.querySelector('#results'),
  metrics: document.querySelector('#metrics'),
  resultSummary: document.querySelector('#result-summary'),
  transactionBody: document.querySelector('#transaction-body'),
  validationList: document.querySelector('#validation-list'),
  rawText: document.querySelector('#raw-text'),
  search: document.querySelector('#search'),
  typeFilter: document.querySelector('#type-filter'),
  exportCsv: document.querySelector('#export-csv'),
  exportXlsx: document.querySelector('#export-xlsx'),
  copyRaw: document.querySelector('#copy-raw'),
  historyList: document.querySelector('#history-list'),
  clearHistory: document.querySelector('#clear-history'),
  themeToggle: document.querySelector('#theme-toggle'),
};

initialise();

function initialise() {
  applySavedSettings();
  wireNavigation();
  wireUpload();
  wireActions();
  renderHistory();
}

function wireNavigation() {
  document.querySelectorAll('.nav-button').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('.nav-button').forEach((item) => item.classList.toggle('active', item === button));
      document.querySelectorAll('.view').forEach((view) => view.classList.remove('active'));
      document.querySelector(`#view-${button.dataset.view}`)?.classList.add('active');
      if (button.dataset.view === 'history') renderHistory();
    });
  });
}

function wireUpload() {
  elements.chooseFile.addEventListener('click', (event) => {
    event.stopPropagation();
    elements.fileInput.click();
  });
  elements.dropZone.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    elements.fileInput.click();
  });
  elements.dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      elements.fileInput.click();
    }
  });
  elements.fileInput.addEventListener('change', () => loadFile(elements.fileInput.files?.[0]));

  for (const eventName of ['dragenter', 'dragover']) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.add('dragging');
    });
  }
  for (const eventName of ['dragleave', 'drop']) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.remove('dragging');
    });
  }
  elements.dropZone.addEventListener('drop', (event) => loadFile(event.dataTransfer?.files?.[0]));
  elements.loadSample.addEventListener('click', async (event) => {
    event.stopPropagation();
    setStatus('Loading sample statement…');
    try {
      const response = await fetch('./sample-statement.txt');
      if (!response.ok) throw new Error(`Sample request failed (${response.status}).`);
      state.rawText = await response.text();
      state.file = { name: 'sample-statement.txt', size: state.rawText.length, type: 'text/plain' };
      finishLoad('Sample statement loaded.');
    } catch (error) {
      setStatus(error.message, 'error');
    }
  });
}

function wireActions() {
  elements.parseButton.addEventListener('click', runParser);
  elements.search.addEventListener('input', renderTable);
  elements.typeFilter.addEventListener('change', renderTable);
  elements.exportCsv.addEventListener('click', exportCsv);
  elements.exportXlsx.addEventListener('click', exportXlsx);
  elements.copyRaw.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.rawText);
      toast('Extracted text copied.');
    } catch {
      toast('Clipboard access was blocked.');
    }
  });
  elements.clearHistory.addEventListener('click', () => {
    state.history = [];
    localStorage.removeItem('statement-parser-history');
    renderHistory();
    toast('History cleared.');
  });
  elements.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('statement-parser-theme', next);
  });

  for (const id of ['date-format', 'currency', 'confidence', 'decimal-separator']) {
    document.querySelector(`#${id}`).addEventListener('change', saveSettings);
  }
}

async function loadFile(file) {
  if (!file) return;
  const error = validateFile(file);
  if (error) {
    setStatus(error, 'error');
    return;
  }

  state.file = file;
  state.result = null;
  elements.results.classList.add('hidden');
  setStatus(`Reading ${file.name}…`);

  try {
    if (isPdf(file)) {
      const extracted = await extractPdf(file, {}, ({ pageNumber, pageCount }) => {
        setStatus(`Extracting PDF page ${pageNumber} of ${pageCount}…`);
      });
      state.rawText = extracted.text;
    } else {
      state.rawText = await file.text();
    }
    finishLoad(`${file.name} loaded · ${formatBytes(file.size)} · ${lineCount(state.rawText)} lines.`);
  } catch (error) {
    state.rawText = '';
    setStatus(error.message || 'The file could not be read.', 'error');
  }
}

function finishLoad(message) {
  setStatus(message, 'success');
  elements.controls.classList.remove('hidden');
  elements.rawText.textContent = state.rawText;
}

function runParser() {
  if (!state.rawText.trim()) {
    setStatus('Load a statement before parsing.', 'error');
    return;
  }

  elements.parseButton.disabled = true;
  elements.parseButton.textContent = 'Parsing…';
  try {
    const settings = getSettings();
    state.result = parseStatement(state.rawText, settings);
    renderResults();
    saveHistoryEntry();
    toast(`${state.result.transactions.length} transaction(s) parsed.`);
  } catch (error) {
    setStatus(error.message || 'Parsing failed.', 'error');
  } finally {
    elements.parseButton.disabled = false;
    elements.parseButton.textContent = 'Parse transactions';
  }
}

function renderResults() {
  const { result } = state;
  elements.results.classList.remove('hidden');
  elements.rawText.textContent = state.rawText;
  renderMetrics();
  renderTable();
  renderValidation();
  const schemaText = result.schema ? 'Column header detected' : 'Fallback parser used';
  elements.resultSummary.textContent = `${result.transactions.length} rows · ${schemaText} · ${result.analysis.direction} order`;
  elements.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderMetrics() {
  const result = state.result;
  const rate = result.analysis.reconciliationRate;
  const metrics = [
    ['Transactions', String(result.stats.count), ''],
    ['Credits', formatMoney(result.stats.totalCredits), 'positive'],
    ['Debits', formatMoney(result.stats.totalDebits), 'negative'],
    ['Net movement', formatMoney(result.stats.netMovement), result.stats.netMovement >= 0 ? 'positive' : 'negative'],
    ['Balance check', rate === null ? 'Not enough data' : `${Math.round(rate * 100)}%`, rate !== null && rate >= 0.9 ? 'positive' : ''],
  ];

  elements.metrics.replaceChildren(...metrics.map(([label, value, className]) => {
    const card = document.createElement('div');
    card.className = `metric ${className}`.trim();
    const labelNode = document.createElement('span');
    labelNode.textContent = label;
    const valueNode = document.createElement('strong');
    valueNode.textContent = value;
    card.append(labelNode, valueNode);
    return card;
  }));
}

function renderTable() {
  if (!state.result) return;
  const query = elements.search.value.trim().toLowerCase();
  const type = elements.typeFilter.value;
  const rows = state.result.transactions.filter((txn) => {
    if (type !== 'all' && txn.type !== type) return false;
    if (!query) return true;
    return [txn.date, txn.description, txn.reference, txn.type].some((value) => String(value ?? '').toLowerCase().includes(query));
  });

  const fragment = document.createDocumentFragment();
  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 7;
    cell.textContent = 'No transactions match the current filter.';
    cell.className = 'muted';
    row.append(cell);
    fragment.append(row);
  } else {
    rows.forEach((txn) => fragment.append(createTransactionRow(txn)));
  }
  elements.transactionBody.replaceChildren(fragment);
}

function createTransactionRow(txn) {
  const row = document.createElement('tr');
  row.append(
    textCell(txn.date),
    descriptionCell(txn),
    typeCell(txn.type),
    numberCell(txn.type === 'debit' ? formatMoney(txn.amount) : '—'),
    numberCell(txn.type === 'credit' ? formatMoney(txn.amount) : '—'),
    numberCell(Number.isFinite(txn.balance) ? formatMoney(txn.balance) : '—'),
    numberCell(`${Math.round(txn.confidence * 100)}%`),
  );
  return row;
}

function descriptionCell(txn) {
  const cell = document.createElement('td');
  const main = document.createElement('div');
  main.textContent = txn.description;
  cell.append(main);
  if (txn.reference) {
    const sub = document.createElement('small');
    sub.className = 'muted';
    sub.textContent = `Ref: ${txn.reference}`;
    cell.append(sub);
  }
  return cell;
}

function typeCell(type) {
  const cell = document.createElement('td');
  const pill = document.createElement('span');
  pill.className = `type-pill ${type}`;
  pill.textContent = type === 'unknown' ? 'Review' : type;
  cell.append(pill);
  return cell;
}

function textCell(value) {
  const cell = document.createElement('td');
  cell.textContent = value ?? '';
  return cell;
}

function numberCell(value) {
  const cell = textCell(value);
  cell.className = 'number';
  return cell;
}

function renderValidation() {
  const result = state.result;
  const items = [];
  const rate = result.analysis.reconciliationRate;
  if (rate !== null && rate >= 0.9) {
    items.push({ good: true, title: 'Balance movement is consistent', detail: `${result.analysis.matchedTransitions} of ${result.analysis.checkedTransitions} checked transitions reconciled.` });
  }
  result.warnings.forEach((warning) => items.push({ good: false, title: humanizeCode(warning.code), detail: warning.message }));
  if (!items.length) items.push({ good: true, title: 'No material issues detected', detail: 'Review the extracted rows before using the output for professional work.' });

  elements.validationList.replaceChildren(...items.map((item) => {
    const card = document.createElement('div');
    card.className = `validation-item ${item.good ? 'good' : ''}`.trim();
    const title = document.createElement('strong');
    title.textContent = item.title;
    const detail = document.createElement('span');
    detail.textContent = item.detail;
    card.append(title, detail);
    return card;
  }));
}

function exportCsv() {
  if (!state.result) return;
  const blob = new Blob([transactionsToCsv(state.result.transactions)], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, outputName('csv'));
  toast('CSV exported.');
}

async function exportXlsx() {
  if (!state.result) return;
  elements.exportXlsx.disabled = true;
  elements.exportXlsx.textContent = 'Preparing…';
  try {
    const { exportExcel } = await import('./export/exportExcel.js');
    await exportExcel(state.result, outputName('xlsx'));
    toast('Excel workbook exported.');
  } catch (error) {
    toast(`Excel export failed: ${error.message}`);
  } finally {
    elements.exportXlsx.disabled = false;
    elements.exportXlsx.textContent = 'Export Excel';
  }
}

function saveHistoryEntry() {
  const file = state.file;
  const entry = {
    id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
    fileName: file?.name ?? 'Pasted text',
    fileSize: Number(file?.size ?? state.rawText.length),
    parsedAt: new Date().toISOString(),
    transactionCount: state.result.transactions.length,
    warningCount: state.result.warnings.length,
  };
  state.history = [entry, ...state.history].slice(0, 20);
  localStorage.setItem('statement-parser-history', JSON.stringify(state.history));
  renderHistory();
}

function renderHistory() {
  if (!elements.historyList) return;
  if (!state.history.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No files have been parsed yet.';
    elements.historyList.replaceChildren(empty);
    return;
  }
  elements.historyList.replaceChildren(...state.history.map((entry) => {
    const item = document.createElement('div');
    item.className = 'history-item';
    const info = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = entry.fileName;
    const meta = document.createElement('span');
    meta.textContent = `${entry.transactionCount} rows · ${entry.warningCount} warnings · ${formatBytes(entry.fileSize)}`;
    info.append(name, document.createElement('br'), meta);
    const date = document.createElement('span');
    date.textContent = new Date(entry.parsedAt).toLocaleString();
    item.append(info, date);
    return item;
  }));
}

function validateFile(file) {
  if (file.size > MAX_FILE_SIZE) return 'The selected file exceeds the 50 MB limit.';
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!['pdf', 'txt', 'csv'].includes(extension)) return 'Choose a PDF, TXT, or CSV file.';
  return null;
}

function isPdf(file) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function getSettings() {
  const dateFormat = document.querySelector('#date-format').value;
  return {
    dateFormat,
    dayFirst: dateFormat !== 'MM/DD/YYYY',
    decimalSeparator: document.querySelector('#decimal-separator').value,
    minConfidence: Number(document.querySelector('#confidence').value),
  };
}

function saveSettings() {
  state.settings = {
    dateFormat: document.querySelector('#date-format').value,
    currency: document.querySelector('#currency').value,
    confidence: document.querySelector('#confidence').value,
    decimalSeparator: document.querySelector('#decimal-separator').value,
  };
  localStorage.setItem('statement-parser-settings', JSON.stringify(state.settings));
}

function applySavedSettings() {
  for (const [key, value] of Object.entries(state.settings)) {
    const element = document.querySelector(`#${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`);
    if (element && [...element.options].some((option) => option.value === String(value))) element.value = String(value);
  }
  const theme = localStorage.getItem('statement-parser-theme')
    ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
}

function formatMoney(value) {
  const code = document.querySelector('#currency').value;
  const config = CURRENCY[code] ?? CURRENCY.INR;
  return `${config.symbol}${Math.abs(Number(value) || 0).toLocaleString(config.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function outputName(extension) {
  const base = (state.file?.name ?? 'bank-statement').replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'bank-statement';
  return `${base}-parsed.${extension}`;
}

function setStatus(message, kind = '') {
  elements.fileStatus.className = `status ${kind}`.trim();
  elements.fileStatus.textContent = message;
}

function toast(message) {
  const node = document.querySelector('#toast');
  node.textContent = message;
  node.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.add('hidden'), 2800);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function lineCount(text) {
  return String(text).split(/\r?\n/).length;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function humanizeCode(code) {
  return String(code).toLowerCase().split('_').map((word) => word[0]?.toUpperCase() + word.slice(1)).join(' ');
}

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value ?? fallback;
  } catch {
    return fallback;
  }
}
