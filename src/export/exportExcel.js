import { strToU8, zipSync } from 'fflate';
import { safeSpreadsheetText } from '../core/csv.js';

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export function buildXlsx(result) {
  const sheets = [
    createTransactionsSheet(result.transactions),
    createSummarySheet(result),
    createValidationSheet(result),
    createRawTextSheet(result.rawText),
  ];

  const files = {
    '[Content_Types].xml': contentTypesXml(sheets.length),
    '_rels/.rels': rootRelationshipsXml(),
    'docProps/app.xml': appPropertiesXml(sheets.map((sheet) => sheet.name)),
    'docProps/core.xml': corePropertiesXml(),
    'xl/workbook.xml': workbookXml(sheets),
    'xl/_rels/workbook.xml.rels': workbookRelationshipsXml(sheets.length),
    'xl/styles.xml': stylesXml(),
  };
  sheets.forEach((sheet, index) => { files[`xl/worksheets/sheet${index + 1}.xml`] = sheet.xml; });

  const encoded = Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)]));
  return zipSync(encoded, { level: 6 });
}

export function exportExcel(result, filename = 'bank-statement-analysis.xlsx') {
  const bytes = buildXlsx(result);
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  downloadBlob(blob, filename);
}

function createTransactionsSheet(transactions) {
  const rows = [
    ['Date', 'Value Date', 'Description', 'Reference', 'Type', 'Debit', 'Credit', 'Balance', 'Confidence', 'Source Line'],
    ...transactions.map((txn) => [
      txn.date,
      txn.valueDate ?? '',
      safeSpreadsheetText(txn.description),
      safeSpreadsheetText(txn.reference ?? ''),
      txn.type,
      txn.type === 'debit' ? Math.abs(txn.amount) : null,
      txn.type === 'credit' ? Math.abs(txn.amount) : null,
      txn.balance,
      txn.confidence,
      txn.sourceLine,
    ]),
  ];
  return {
    name: 'Transactions',
    xml: worksheetXml(rows, {
      widths: [13, 13, 52, 22, 11, 16, 16, 17, 13, 12],
      numericColumns: new Set([5, 6, 7]),
      percentColumns: new Set([8]),
      freezeHeader: true,
      autoFilter: true,
    }),
  };
}

function createSummarySheet(result) {
  const rate = result.analysis.reconciliationRate;
  const rows = [
    ['Metric', 'Value'],
    ['Transactions', result.stats.count],
    ['Total credits', result.stats.totalCredits],
    ['Total debits', result.stats.totalDebits],
    ['Net movement', result.stats.netMovement],
    ['Unclassified amount', result.stats.unknownAmount],
    ['Opening balance label', result.statementInfo?.openingBalance ?? ''],
    ['Closing balance label', result.statementInfo?.closingBalance ?? ''],
    ['First parsed balance', result.stats.firstBalance ?? ''],
    ['Last parsed balance', result.stats.lastBalance ?? ''],
    ['Detected statement order', result.analysis.direction],
    ['Balance transitions checked', result.analysis.checkedTransitions],
    ['Reconciliation rate', rate ?? 'Not enough data'],
    ['Possible duplicates', result.analysis.duplicates.length],
    ['Warnings', result.warnings.length],
  ];
  return {
    name: 'Summary',
    xml: worksheetXml(rows, {
      widths: [32, 24],
      numericCells: new Set(['B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10']),
      percentCells: typeof rate === 'number' ? new Set(['B13']) : new Set(),
      freezeHeader: true,
    }),
  };
}

function createValidationSheet(result) {
  const rows = [['Category', 'Line / Row', 'Message', 'Variance']];
  result.warnings.forEach((warning) => rows.push([warning.code, warning.line ?? '', warning.message, '']));
  result.analysis.mismatches.forEach((item) => rows.push([
    'BALANCE_MISMATCH',
    item.index + 1,
    `${item.date}: expected ${item.expectedBalance}, found ${item.actualBalance}`,
    item.variance,
  ]));
  result.analysis.duplicates.forEach((item) => rows.push([
    'POSSIBLE_DUPLICATE',
    item.duplicateIndex + 1,
    `Matches transaction row ${item.firstIndex + 1}.`,
    '',
  ]));
  if (rows.length === 1) rows.push(['OK', '', 'No material validation issues were detected. Review the parsed rows before professional use.', '']);
  return {
    name: 'Validation',
    xml: worksheetXml(rows, {
      widths: [23, 13, 82, 16],
      numericColumns: new Set([3]),
      freezeHeader: true,
      autoFilter: true,
    }),
  };
}

function createRawTextSheet(rawText) {
  const rows = [['Line', 'Extracted text']];
  String(rawText).split('\n').forEach((line, index) => rows.push([index + 1, safeSpreadsheetText(line)]));
  return {
    name: 'Raw Text',
    xml: worksheetXml(rows, { widths: [10, 120], freezeHeader: true }),
  };
}

function worksheetXml(rows, options = {}) {
  const {
    widths = [], numericColumns = new Set(), percentColumns = new Set(),
    numericCells = new Set(), percentCells = new Set(), freezeHeader = false, autoFilter = false,
  } = options;
  const maxColumns = Math.max(1, ...rows.map((row) => row.length));
  const lastCell = `${columnName(maxColumns - 1)}${Math.max(1, rows.length)}`;

  const colsXml = widths.length
    ? `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const viewXml = freezeHeader
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';

  const rowXml = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = `${columnName(columnIndex)}${rowIndex + 1}`;
      const header = rowIndex === 0;
      const numeric = numericCells.has(ref) || numericColumns.has(columnIndex);
      const percent = percentCells.has(ref) || percentColumns.has(columnIndex);
      return cellXml(ref, value, header ? 1 : percent ? 3 : numeric ? 2 : 0);
    }).join('');
    return `<row r="${rowIndex + 1}"${rowIndex === 0 ? ' ht="24" customHeight="1"' : ''}>${cells}</row>`;
  }).join('');

  return `${XML_HEADER}<worksheet xmlns="${MAIN_NS}">${viewXml}<dimension ref="A1:${lastCell}"/>${colsXml}<sheetData>${rowXml}</sheetData>${autoFilter ? `<autoFilter ref="A1:${lastCell}"/>` : ''}</worksheet>`;
}

function cellXml(ref, value, style) {
  const styleAttr = style ? ` s="${style}"` : '';
  if (value === null || value === undefined || value === '') return `<c r="${ref}"${styleAttr}/>`;
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${styleAttr}><v>${value}</v></c>`;
  const text = xmlEscape(String(value));
  const preserve = /^\s|\s$|\n/.test(String(value)) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t${preserve}>${text}</t></is></c>`;
}

function contentTypesXml(sheetCount) {
  const sheets = Array.from({ length: sheetCount }, (_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  return `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${sheets}</Types>`;
}

function rootRelationshipsXml() {
  return `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
}

function workbookXml(sheets) {
  const sheetXml = sheets.map((sheet, index) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  return `${XML_HEADER}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets>${sheetXml}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
}

function workbookRelationshipsXml(sheetCount) {
  const sheets = Array.from({ length: sheetCount }, (_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('');
  return `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets}<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
}

function stylesXml() {
  return `${XML_HEADER}<styleSheet xmlns="${MAIN_NS}"><numFmts count="0"/><fonts count="2"><font><sz val="11"/><name val="Aptos"/><family val="2"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Aptos Display"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17324D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`;
}

function appPropertiesXml(sheetNames) {
  const titles = sheetNames.map((name) => `<vt:lpstr>${xmlEscape(name)}</vt:lpstr>`).join('');
  return `${XML_HEADER}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Statement Parser Pro</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>${sheetNames.length}</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="${sheetNames.length}" baseType="lpstr">${titles}</vt:vector></TitlesOfParts><Company></Company><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>2.0</AppVersion></Properties>`;
}

function corePropertiesXml() {
  const now = new Date().toISOString();
  return `${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Statement Parser Pro</dc:creator><cp:lastModifiedBy>Statement Parser Pro</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
}

function columnName(index) {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function xmlEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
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
