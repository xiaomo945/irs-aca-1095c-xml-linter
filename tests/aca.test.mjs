import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rules = require('../src/acaRules.js');
const ROOT = path.resolve(import.meta.dirname, '..');

test('passes valid 1095-C AIR XML and masks SSNs in errors', () => {
  const okXml = '<Form1095CUpstreamDetail><SSN>214-88-4910</SSN><AnnualOfferOfCoverageCd>1A</AnnualOfferOfCoverageCd><AnnualSafeHarborCd>2C</AnnualSafeHarborCd></Form1095CUpstreamDetail>';
  const ok = rules.validateAcaText(okXml, 'ok.xml');
  assert.equal(ok.valid, true);
  assert.equal(ok.recordsChecked, 1);

  const badCsv = [
    'Employee Name,SSN,Line 14 Code,Line 15 Monthly Cost,Line 16 Code',
    'Alice,000-12-3456,1A,145.00,2C',
    'Bob,441-59-2204,1E,,2C',
    'Carol,308-74-9182,1E,195.00,2G',
    'Dave,512-33-6015,1H,,2C'
  ].join('\n');
  const res = rules.validateAcaText(badCsv, 'bad.csv');
  const codes = res.findings.map((f) => f.ruleId);
  for (const c of ['ACA_SSN_INVALID', 'ACA_LINE15_FORBIDDEN', 'ACA_LINE15_REQUIRED', 'ACA_AFFORDABILITY_2026_FPL', 'ACA_4980H_NO_OFFER_RISK']) {
    assert.ok(codes.includes(c), `Expected ${c} in ${codes.join(',')}`);
  }
  const serialized = JSON.stringify(res);
  assert.ok(!serialized.includes('441-59-2204') && !serialized.includes('441592204'));
  assert.ok(serialized.includes('XXX-XX-2204'));

  const badManifest = '<ACATransmitterManifestReqDtl><TCC>BAD</TCC><PaymentYr>1999</PaymentYr></ACATransmitterManifestReqDtl><Form1094CUpstreamDetail><EIN>12345</EIN><Form1095CAttachedCnt>3</Form1095CAttachedCnt></Form1094CUpstreamDetail>' + okXml;
  const mRes = rules.validateAcaText(badManifest, 'manifest.xml');
  const mCodes = mRes.findings.map((f) => f.ruleId);
  for (const c of ['ACA_MANIFEST_TCC_INVALID', 'ACA_MANIFEST_TAXYR_INVALID', 'ACA_MANIFEST_EIN_INVALID', 'ACA_MANIFEST_COUNT_MISMATCH']) {
    assert.ok(mCodes.includes(c), `Expected ${c} in ${mCodes.join(',')}`);
  }
});

test('enforces all redlines across package files', () => {
  assert.equal(rules.toSarif([]).version, '2.1.0');
  const forbidden = /\b(Permanent|Lifetime|Forever|Perpetual|PayPal|useaitools\.me|workers\.dev|prod_4jslo|prod_6NCT|prod_3jJI|prod_7O6F|Zero-PII|RAM-only)\b|\u2014|49\/yr|19\/mo|3 free|5 free/i;
  for (const rel of ['package.json', 'README.md', 'CHANGELOG.md', 'src/extension.js', 'src/cli.js', 'src/acaRules.js']) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!forbidden.test(content), `Redline hit in ${rel}`);
  }
});
