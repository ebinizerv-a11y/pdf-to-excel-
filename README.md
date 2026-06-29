# Bank Statement Parser

A clean, browser-based tool to extract and export transactions from PDF or text bank statements — no server, no dependencies to install, works fully offline after the first load.

![Bank Statement Parser](https://img.shields.io/badge/works%20offline-yes-brightgreen) ![no server required](https://img.shields.io/badge/server-not%20required-blue)

---

## Features

- **PDF support** — extracts text from text-based PDFs using PDF.js (loaded from CDN)
- **TXT / CSV support** — paste or upload plain text exports from your bank
- **Configurable parsing** — set date format, currency symbol, column separator, minimum columns
- **Smart transaction detection** — heuristically detects credits vs debits from keywords and line structure
- **Summary stats** — total credits, debits, net balance
- **Search & filter** — full-text search and credit/debit filter
- **Sortable columns** — click any header to sort
- **Export** — download CSV or XLSX, or copy as tab-separated text
- **Dark mode** — automatic (follows system) or manual
- **Settings & history** — preferences and parse history stored in localStorage

---

## Getting started

### Option 1 — Open directly in browser (simplest)

```bash
git clone https://github.com/YOUR_USERNAME/bank-statement-parser.git
cd bank-statement-parser
open index.html        # macOS
# or
xdg-open index.html   # Linux
# or just double-click index.html in your file explorer
```

### Option 2 — Serve locally (recommended for PDFs)

Some browsers block PDF.js when running from `file://`. Use a local server:

```bash
# Python 3
cd bank-statement-parser
python3 -m http.server 8080

# Then open:
# http://localhost:8080
```

Or with Node.js:

```bash
npx serve .
# opens on http://localhost:3000
```

Or with VS Code — install the **Live Server** extension, right-click `index.html` → "Open with Live Server".

---

## Project structure

```
bank-statement-parser/
├── index.html          # Main HTML — layout, upload zone, table, tabs
├── src/
│   ├── style.css       # All styles (light + dark theme, responsive)
│   ├── parser.js       # Pure parsing logic (no DOM, easily testable)
│   └── app.js          # UI controller — file handling, rendering, export
└── README.md
```

---

## How parsing works

1. Text is extracted line by line from the uploaded file
2. Each line is scanned for a date matching your selected format
3. Monetary values are extracted using a regex tuned to your currency symbol
4. The last number on a line is treated as the balance; the second-last as the amount
5. Credit/debit type is inferred from keywords: `CR`, `credit`, `DR`, `debit`, `+`, `-`

### Tips for best results

| Situation | Fix |
|---|---|
| No transactions found | Switch to the **Raw text** tab and check what was extracted. Adjust date format or min columns. |
| Scanned PDF (image-based) | The parser cannot read image PDFs. Export a text-based PDF from your bank's portal instead. |
| Wrong credit/debit labels | Your bank may use non-standard keywords. The type column is editable in the exported CSV. |
| Date not detected | Make sure the date format dropdown matches your bank's format. |

---

## Supported date formats

| Format | Example |
|---|---|
| DD/MM/YYYY | 25/06/2025 |
| MM/DD/YYYY | 06/25/2025 |
| YYYY-MM-DD | 2025-06-25 |
| DD-MM-YYYY | 25-06-2025 |
| DD MMM YYYY | 25 Jun 2025 |

---

## Export formats

- **CSV** — compatible with Excel, Google Sheets, LibreOffice
- **XLSX** — native Excel format (uses SheetJS, loaded on demand)
- **Copy** — tab-separated text, paste directly into any spreadsheet

---

## Browser compatibility

Works in all modern browsers: Chrome, Firefox, Safari, Edge. PDF extraction requires an internet connection on first load to fetch PDF.js from CDN.

---

## License

MIT — free to use, modify, and distribute.
