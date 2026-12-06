import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PDFDocument } from 'pdf-lib';
import { sourceLoader } from './source-loader.mjs';
import { syntheticAsOf as asOf, syntheticHistory } from './synthetic-history.mjs';
const trades = syntheticHistory();
const { generateWeeklyReportPdf } = sourceLoader()('src/lib/reports/weekly-pdf.ts');
const pdf = await generateWeeklyReportPdf({ trades, asOf, user_email: 'synthetic@example.test',
  user_name: 'Élodie → 東京 🧪 ' + 'long_unbroken_identifier_'.repeat(80) + 'END_OF_NAME',
  period_start: '2026-10-05T00:00:00Z', period_end: '2026-10-12T00:00:00Z' });
const path = new URL('./synthetic-weekly.pdf', import.meta.url);
writeFileSync(path, pdf);
const document = await PDFDocument.load(pdf);
assert(document.getPageCount() > 1);
execFileSync('/opt/homebrew/bin/pdftotext', ['-layout', path.pathname, new URL('./synthetic-weekly.txt', import.meta.url).pathname]);
const text = readFileSync(new URL('./synthetic-weekly.txt', import.meta.url), 'utf8');
for (const expected of ['END_OF_NAME', 'P&L brut : 1200.00 USDT', 'Frais enregistrés : 240.00 USDT', 'P&L net : 960.00 USDT', '120', '\\u{2192}', '\\u{6771}', '\\u{1f9ea}', 'rendement futur']) assert(text.includes(expected), expected);
assert(!text.includes(' €')); assert(!text.includes('la plus puissante'));
assert(text.includes(`${document.getPageCount()}/${document.getPageCount()}`));
const evidence = { runtime: process.version, pages: document.getPageCount(), positions: 120, gross: 1200, fees: 240, net: 960, mixedGrossNet: true,
  currency: 'USDT', textComplete: true, unicodeEscaped: true, actualPdfLib: true, delivery: 'NOT_EXECUTED', visualReview: 'PENDING' };
writeFileSync(new URL('./pdf-qa.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence));
