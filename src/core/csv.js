export function transactionsToCsv(transactions) {
  const rows = [
    ['Date', 'Value Date', 'Description', 'Reference', 'Type', 'Debit', 'Credit', 'Amount', 'Balance', 'Confidence', 'Source Line'],
    ...transactions.map((txn) => [
      txn.date,
      txn.valueDate ?? '',
      safeSpreadsheetText(txn.description),
      safeSpreadsheetText(txn.reference ?? ''),
      txn.type,
      txn.type === 'debit' ? Math.abs(txn.amount) : '',
      txn.type === 'credit' ? Math.abs(txn.amount) : '',
      txn.amount,
      txn.balance ?? '',
      txn.confidence,
      txn.sourceLine,
    ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

export function safeSpreadsheetText(value) {
  const text = String(value ?? '');
  return /^[=+\-@]/.test(text.trimStart()) ? `'${text}` : text;
}

function csvCell(value) {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}
