# Original Repository Review

Repository reviewed: `ebinizerv-a11y/pdf-to-excel-`

## Critical defects

### 1. The committed file structure does not match `index.html`

`index.html` loads:

```html
<link rel="stylesheet" href="src/style.css" />
<script src="src/parser.js"></script>
<script src="src/app.js"></script>
```

The repository root did not contain the required `src/` directory. This causes 404 responses for the stylesheet and both application scripts, leaving the page unstyled and non-functional.

### 2. The root `parser.js` is not a parser

Its header identifies it as `app.js`, and it contains DOM access, upload handling, rendering, export, settings, and history. It calls `Parser.parse`, `Parser.stats`, and `Parser.toCSV`, but the actual `Parser` implementation was not present.

Likely browser error:

```text
ReferenceError: Parser is not defined
```

### 3. Git internal files were committed as project files

Files such as hook samples, refs, config-like files, object hashes, `index`, and `master` appeared in the project root. These are repository metadata and should never be normal source files.

## High-severity design issues

- PDF extraction grouped items by rounded Y coordinate but did not reliably order items by X within each line.
- A one-pixel Y difference could split a visual row; rounded coordinates are too brittle.
- Credit/debit inference examined broad line keywords and could mistake a balance suffix such as `CR` for the transaction type.
- There was no actual parser module or automated test suite.
- Scanned PDFs were unsupported, but there was no proactive text-volume check.
- Non-PDF files were trusted based only on extension and read without a size limit.
- Dynamic dependency loading had no timeout, failure message, integrity check, or retry control.
- The README claimed an offline architecture while dependencies were fetched from CDNs.
- Parse history did not store a filename even though the UI described previously parsed files.
- Local-storage JSON was parsed at startup without corruption recovery.

## Security and reliability issues

- File names and exception messages were inserted with `innerHTML`; user-derived values should use `textContent`.
- CSV export did not neutralise spreadsheet formulas beginning with `=`, `+`, `-`, or `@`.
- No maximum file size or page limit existed.
- No duplicate detection, confidence score, audit trail, or balance reconciliation existed.
- No test or CI workflow prevented regressions.

## Improvements in this replacement

- Correct Vite project structure and pinned dependencies.
- Pure parser modules separated from UI code.
- Coordinate-aware PDF line reconstruction.
- Opening-balance and balance-delta inference.
- Ascending/descending statement support.
- International amount and date handling.
- Duplicate, reconciliation, and confidence analysis.
- Safe DOM rendering and formula-injection protection.
- Multi-sheet Excel export.
- Tests and GitHub Actions.
- Metadata-only local history and clear privacy disclosures.

## Clean migration to your GitHub repository

Do not copy this folder over the polluted working tree. Create a clean branch or fresh local clone, remove all tracked files except `.git`, then copy the replacement project.

```bash
# In a clean clone of your repository
git checkout -b rebuild/v2

git rm -r .
# Copy the contents of bank-statement-parser-pro into the repository root.

git add .
git commit -m "Rebuild bank statement parser with tests and Excel export"
git push -u origin rebuild/v2
```

Review the branch in GitHub, then merge it into `main`.
