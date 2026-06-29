# Bank Statement Parser Pro

A privacy-first browser application that converts text-based bank statement PDFs, TXT files, and CSV exports into structured transactions and a review-ready Excel workbook.

## Why this version exists

The original repository had a broken file layout: `index.html` referenced files under `src/`, but those files were not committed in that location. The only root JavaScript file was the UI controller, not the parser it claimed to be. This project replaces that structure with a complete, testable application.

## Main capabilities

- Local PDF extraction with PDF.js; statement files are not uploaded.
- Coordinate-aware PDF line reconstruction with tab separators for likely columns.
- Indian and international money formats, including `1,23,456.78`, `1,234.56`, `1.234,56`, `CR`, `DR`, signs, and parentheses.
- Automatic date parsing for common statement formats.
- Multiline narration handling.
- Debit/credit classification using explicit markers, column headers, narration keywords, opening balance, and balance movement.
- Ascending and descending statement-order detection.
- Balance reconciliation, duplicate detection, confidence scoring, and warnings.
- CSV export protected against spreadsheet-formula injection.
- Excel workbook with Transactions, Summary, Validation, and Raw Text sheets.
- Local metadata-only history; statement content is not persisted.
- Responsive, accessible UI with dark mode.
- Automated tests and GitHub Actions CI.

## Requirements

- Node.js 20.19 or newer; Node.js 22 is recommended.
- A modern Chromium, Firefox, or Safari browser.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

## Verify the project

```bash
npm test
npm run build
```

The core test suite uses Node's built-in test runner and covers money parsing, dates, multiline narrations, ascending/descending balance inference, CSV security, and layout reconstruction.

## Production build

```bash
npm run build
npm run preview
```

The generated site is in `dist/`. The Vite `base` is set to `./`, so the build can also be hosted from a subdirectory or GitHub Pages.

## Project structure

```text
bank-statement-parser-pro/
├── .github/workflows/ci.yml
├── public/sample-statement.txt
├── src/
│   ├── core/
│   │   ├── csv.js
│   │   ├── dates.js
│   │   ├── money.js
│   │   ├── parser.js
│   │   └── reconcile.js
│   ├── export/exportExcel.js
│   ├── pdf/extractPdf.js
│   ├── main.js
│   └── style.css
├── tests/
├── index.html
├── package.json
├── REVIEW.md
└── vite.config.js
```

## Important limitations

PDF is a visual format, not a transaction-data format. Banks use different layouts and some PDFs contain only scanned images. This application is designed to produce a strong first-pass extraction, not an unquestionable accounting record.

- Scanned/image PDFs require OCR and are currently rejected with a clear message.
- Password-protected PDFs must be unlocked first.
- Complex multi-table layouts can require a bank-specific profile.
- Every result should be reviewed before accounting, tax, audit, lending, or legal use.

## Highest-value next upgrades

1. Add opt-in OCR using a local Tesseract worker for scanned statements.
2. Add bank-specific profiles based on column coordinates and statement headers.
3. Add an editable review grid so users can correct type, amount, or balance before export.
4. Add encrypted local session recovery with an explicit user opt-in.
5. Add anonymised fixtures for major Indian banks and regression tests for each layout.
6. Add a PWA service worker after dependency files are self-hosted and cache-safe.

## Privacy and security

- Statement contents remain in browser memory.
- Only file metadata is stored in `localStorage` for history.
- User-provided text is rendered with DOM `textContent`, not unsafe HTML.
- CSV and Excel text beginning with `=`, `+`, `-`, or `@` is neutralised.
- Dependencies are pinned in `package.json`.

See [SECURITY.md](SECURITY.md) for reporting security issues.

## License

MIT.
