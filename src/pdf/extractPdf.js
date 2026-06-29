import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const DEFAULTS = {
  yTolerance: 2.5,
  minColumnGap: 12,
  maxPages: 500,
};

/**
 * Extract text while preserving likely columns with tab separators.
 * Nothing is uploaded: PDF.js runs entirely in the browser.
 */
export async function extractPdf(file, options = {}, onProgress = () => {}) {
  const settings = { ...DEFAULTS, ...options };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    useWorkerFetch: false,
    isEvalSupported: false,
  });

  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (error) {
    throw normalizePdfError(error);
  }

  const pageCount = pdf.numPages;
  if (pageCount > settings.maxPages) {
    await pdf.destroy();
    throw new Error(`This PDF has ${pdf.numPages} pages. The configured limit is ${settings.maxPages}.`);
  }

  const pages = [];
  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false });
      const lines = reconstructLines(content.items, settings);
      pages.push({ pageNumber, lines, text: lines.map((line) => line.text).join('\n') });
      onProgress({ pageNumber, pageCount, percent: Math.round((pageNumber / pageCount) * 100) });
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }

  const text = pages.map((page) => `--- Page ${page.pageNumber} ---\n${page.text}`).join('\n');
  const visibleCharacters = text.replace(/\s/g, '').length;
  if (visibleCharacters < Math.max(20, pageCount * 5)) {
    throw new Error('Very little selectable text was found. This is probably a scanned/image PDF and needs OCR.');
  }

  return { text, pages, pageCount: pages.length };
}

export function reconstructLines(items, { yTolerance = 2.5, minColumnGap = 12 } = {}) {
  const normalized = items
    .filter((item) => typeof item.str === 'string' && item.str.trim())
    .map((item) => ({
      text: item.str.trim(),
      x: Number(item.transform?.[4] ?? 0),
      y: Number(item.transform?.[5] ?? 0),
      width: Math.max(Number(item.width ?? 0), estimateWidth(item.str)),
      height: Number(item.height ?? 0),
    }))
    .sort((a, b) => (Math.abs(b.y - a.y) > yTolerance ? b.y - a.y : a.x - b.x));

  const groups = [];
  for (const item of normalized) {
    let line = groups.find((candidate) => Math.abs(candidate.y - item.y) <= yTolerance);
    if (!line) {
      line = { y: item.y, items: [] };
      groups.push(line);
    }
    line.items.push(item);
    line.y = (line.y * (line.items.length - 1) + item.y) / line.items.length;
  }

  return groups
    .sort((a, b) => b.y - a.y)
    .map((group) => {
      const sorted = group.items.sort((a, b) => a.x - b.x);
      const chunks = [];
      let previousEnd = null;
      for (const item of sorted) {
        if (previousEnd !== null) {
          const gap = item.x - previousEnd;
          chunks.push(gap >= minColumnGap ? '\t' : ' ');
        }
        chunks.push(item.text);
        previousEnd = Math.max(previousEnd ?? item.x, item.x + item.width);
      }
      return { y: group.y, text: chunks.join('').replace(/ +/g, ' ').trim(), items: sorted };
    });
}

function estimateWidth(text) {
  return String(text).length * 5;
}

function normalizePdfError(error) {
  const message = String(error?.message ?? error ?? 'Unable to read the PDF.');
  if (/password/i.test(message)) return new Error('The PDF is password-protected. Remove the password and try again.');
  if (/invalid pdf/i.test(message)) return new Error('The selected file is not a valid PDF or is corrupted.');
  return new Error(message);
}
