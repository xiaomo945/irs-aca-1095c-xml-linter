'use strict';

/**
 * Deterministic local IRS ACA 1095-C AIR XML & CSV Preflight Validator.
 * Masks SSNs to last-4 in all diagnostics and SARIF output.
 * Technical format preflight only; not tax, benefits, or legal advice.
 */

const VALID_LINE14 = new Set([
  '1A', '1B', '1C', '1D', '1E', '1F', '1G', '1H', '1I', '1J', '1K',
  '1L', '1M', '1N', '1O', '1P', '1Q', '1R', '1S', '1T', '1U'
]);
const REQUIRE_LINE15 = new Set(['1B', '1C', '1D', '1E', '1J', '1K', '1L', '1M', '1N', '1O', '1P', '1Q', '1T', '1U']);
const FORBID_LINE15 = new Set(['1A', '1F', '1G', '1H']);
const VALID_LINE16 = new Set(['', '2A', '2B', '2C', '2D', '2E', '2F', '2G', '2H', '2I']);
const NO_OFFER_OK_16 = new Set(['2A', '2B', '2D', '2E']);
const FPL_2026_MAX_CENTS = 12989; // $15,650 * 9.96% / 12

function cleanDigits(raw) {
  return String(raw == null ? '' : raw).replace(/[^0-9]/g, '');
}

function maskSsnLast4(raw) {
  const d = cleanDigits(raw);
  return d ? `XXX-XX-${d.slice(-4).padStart(4, '0')}` : 'XXX-XX-0000';
}

function parseCents(raw) {
  const cleaned = String(raw == null ? '' : raw).replace(/[$,\s]/g, '');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return NaN;
  return Math.round(Number(cleaned) * 100);
}

function extractTag(block, rx) {
  const m = block.match(rx);
  return m ? String(m[1] || '').trim() : '';
}

function validateSsn9(rawDigits) {
  if (!/^\d{9}$/.test(rawDigits)) return 'SSN must be exactly 9 numeric digits.';
  const area = Number(rawDigits.slice(0, 3));
  if (area === 0 || area === 666 || area >= 900) return `Invalid SSA SSN area prefix (${rawDigits.slice(0, 3)} rejected by IRS AIR).`;
  if (rawDigits.slice(3, 5) === '00' || rawDigits.slice(5) === '0000') return 'Invalid SSN group or serial zero segment.';
  return null;
}

function parseAcaXml(xmlText) {
  const blocks = String(xmlText || '').match(/<(?:[a-zA-Z0-9_-]+:)?Form1095CUpstreamDetail\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?Form1095CUpstreamDetail>/gi) || [];
  return blocks.map((blk, idx) => {
    const rawSsn = extractTag(blk, /<(?:[a-zA-Z0-9_-]+:)?SSN>([^<]+)<\//i);
    const l14 = extractTag(blk, /<(?:[a-zA-Z0-9_-]+:)?(?:AnnualOfferOfCoverageCd|JanOfferCd)>([^<]+)<\//i).toUpperCase();
    const l15Raw = extractTag(blk, /<(?:[a-zA-Z0-9_-]+:)?(?:AnnualEmployeeRequiredContriAmt|JanEmployeeRequiredContriAmt)>([^<]+)<\//i);
    const l16 = extractTag(blk, /<(?:[a-zA-Z0-9_-]+:)?(?:AnnualSafeHarborCd|JanSafeHarborCd)>([^<]+)<\//i).toUpperCase();
    return {
      recordId: `REC-${idx + 1}`,
      ssnDigits: cleanDigits(rawSsn),
      line14: l14,
      hasLine15: l15Raw !== '',
      line15Cents: l15Raw !== '' ? parseCents(l15Raw) : NaN,
      line16: l16
    };
  });
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function parseAcaCsv(csvText) {
  const lines = String(csvText || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const hdrs = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, ''));
  const findCol = (names) => {
    for (const n of names) {
      const idx = hdrs.indexOf(n);
      if (idx !== -1) return idx;
    }
    return -1;
  };
  const iSsn = findCol(['ssn', 'empssn', 'socialsecurity']);
  const i14 = findCol(['line14code', 'line14', 'offercode', 'all1214']);
  const i15 = findCol(['line15monthlycost', 'line15', 'employeecost', 'all1215']);
  const i16 = findCol(['line16code', 'line16', 'safeharbor', 'all1216']);
  return lines.slice(1).map((line, idx) => {
    const cols = parseCsvLine(line);
    const l15Raw = i15 >= 0 ? (cols[i15] || '') : '';
    return {
      recordId: `ROW-${idx + 2}`,
      ssnDigits: iSsn >= 0 ? cleanDigits(cols[iSsn]) : '',
      line14: i14 >= 0 ? String(cols[i14] || '').toUpperCase().trim() : '',
      hasLine15: l15Raw !== '',
      line15Cents: l15Raw !== '' ? parseCents(l15Raw) : NaN,
      line16: i16 >= 0 ? String(cols[i16] || '').toUpperCase().trim() : ''
    };
  });
}

function validateAirHeader(xmlText, parsed1095Count, fileName) {
  const findings = [];
  const hasManifest = /<(?:[a-zA-Z0-9_-]+:)?(?:ACATransmitterManifestReqDtl|Form1094CUpstreamDetail|Form109495CTransmittalUpstream)\b/i.test(xmlText);
  if (!hasManifest) return findings;

  const tcc = extractTag(xmlText, /<(?:[a-zA-Z0-9_-]+:)?TCC>([^<]+)<\//i);
  if (tcc && !/^[A-Za-z0-9]{5}$/.test(tcc)) {
    findings.push({ ruleId: 'ACA_MANIFEST_TCC_INVALID', severity: 'CRITICAL', file: fileName, recordId: 'HEADER', maskedSsn: 'HEADER', message: `HEADER: TCC "${tcc}" must be exactly 5 alphanumeric characters.` });
  }
  const ein = extractTag(xmlText, /<(?:[a-zA-Z0-9_-]+:)?EIN>([^<]+)<\//i);
  if (ein && !/^\d{9}$/.test(cleanDigits(ein))) {
    findings.push({ ruleId: 'ACA_MANIFEST_EIN_INVALID', severity: 'CRITICAL', file: fileName, recordId: 'HEADER', maskedSsn: 'HEADER', message: `HEADER: EIN must contain exactly 9 numeric digits.` });
  }
  const taxYr = extractTag(xmlText, /<(?:[a-zA-Z0-9_-]+:)?(?:TaxYr|PaymentYr)>([^<]+)<\//i);
  if (taxYr && !/^20(?:1[5-9]|2\d|30)$/.test(taxYr)) {
    findings.push({ ruleId: 'ACA_MANIFEST_TAXYR_INVALID', severity: 'CRITICAL', file: fileName, recordId: 'HEADER', maskedSsn: 'HEADER', message: `HEADER: TaxYr/PaymentYr "${taxYr}" is outside valid ACA filing years (2015-2030).` });
  }
  const attachedCntRaw = extractTag(xmlText, /<(?:[a-zA-Z0-9_-]+:)?(?:Form1095CAttachedCnt|TotalPayeeRecordCnt)>([^<]+)<\//i);
  if (attachedCntRaw && parsed1095Count > 0) {
    const expected = Number(attachedCntRaw);
    if (!Number.isInteger(expected) || expected !== parsed1095Count) {
      findings.push({ ruleId: 'ACA_MANIFEST_COUNT_MISMATCH', severity: 'CRITICAL', file: fileName, recordId: 'HEADER', maskedSsn: 'HEADER', message: `HEADER: Declared record count (${attachedCntRaw}) does not match parsed Form1095CUpstreamDetail count (${parsed1095Count}).` });
    }
  }
  return findings;
}

function validateAcaText(rawText, fileName = '1095c.xml') {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { valid: false, recordsChecked: 0, findings: [{ ruleId: 'ACA_EMPTY_INPUT', severity: 'CRITICAL', file: fileName, recordId: 'FILE', maskedSsn: 'XXX-XX-0000', message: 'Empty ACA 1095-C XML/CSV input.' }] };
  }
  const isXml = trimmed.startsWith('<');
  const records = isXml ? parseAcaXml(trimmed) : parseAcaCsv(trimmed);
  const headerFindings = isXml ? validateAirHeader(trimmed, records.length, fileName) : [];
  if (records.length === 0 && headerFindings.length === 0) {
    return { valid: false, recordsChecked: 0, findings: [{ ruleId: 'ACA_NO_RECORDS_FOUND', severity: 'CRITICAL', file: fileName, recordId: 'FILE', maskedSsn: 'XXX-XX-0000', message: 'No Form1095CUpstreamDetail XML nodes or CSV data rows found.' }] };
  }

  const findings = [...headerFindings];
  for (const r of records) {
    const masked = maskSsnLast4(r.ssnDigits);
    const ssnErr = validateSsn9(r.ssnDigits);
    if (ssnErr) {
      findings.push({ ruleId: 'ACA_SSN_INVALID', severity: 'CRITICAL', file: fileName, recordId: r.recordId, maskedSsn: masked, message: `${r.recordId} (${masked}): ${ssnErr}` });
    }
    if (!VALID_LINE14.has(r.line14)) {
      findings.push({ ruleId: 'ACA_LINE14_INVALID', severity: 'CRITICAL', file: fileName, recordId: r.recordId, maskedSsn: masked, message: `${r.recordId} (${masked}): Line 14 code "${r.line14 || 'blank'}" is invalid.` });
    }
    if (!VALID_LINE16.has(r.line16)) {
      findings.push({ ruleId: 'ACA_LINE16_INVALID', severity: 'HIGH', file: fileName, recordId: r.recordId, maskedSsn: masked, message: `${r.recordId} (${masked}): Line 16 code "${r.line16}" is invalid.` });
    }
    if (REQUIRE_LINE15.has(r.line14) && (!r.hasLine15 || !Number.isFinite(r.line15Cents))) {
      findings.push({ ruleId: 'ACA_LINE15_REQUIRED', severity: 'CRITICAL', file: fileName, recordId: r.recordId, maskedSsn: masked, message: `${r.recordId} (${masked}): Line 14 "${r.line14}" requires a numeric Line 15 monthly cost.` });
    }
    if (FORBID_LINE15.has(r.line14) && r.hasLine15) {
      findings.push({ ruleId: 'ACA_LINE15_FORBIDDEN', severity: 'HIGH', file: fileName, recordId: r.recordId, maskedSsn: masked, message: `${r.recordId} (${masked}): Line 14 "${r.line14}" must leave Line 15 blank per IRS instructions.` });
    }
    if (r.hasLine15 && Number.isFinite(r.line15Cents) && r.line15Cents > FPL_2026_MAX_CENTS && r.line16 === '2G') {
      findings.push({ ruleId: 'ACA_AFFORDABILITY_2026_FPL', severity: 'CRITICAL', file: fileName, recordId: r.recordId, maskedSsn: masked, message: `${r.recordId} (${masked}): Line 15 exceeds 2026 9.96% FPL safe harbor ($129.89/mo) while claiming code 2G.` });
    }
    if (r.line14 === '1H' && !NO_OFFER_OK_16.has(r.line16)) {
      findings.push({ ruleId: 'ACA_4980H_NO_OFFER_RISK', severity: 'HIGH', file: fileName, recordId: r.recordId, maskedSsn: masked, message: `${r.recordId} (${masked}): Line 14 "1H" (no offer) lacks a qualifying Line 16 exemption code (2A/2B/2D/2E).` });
    }
  }
  return { valid: findings.length === 0, recordsChecked: records.length, findings };
}

function toSarif(findings, version = '1.0.0') {
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'IRS ACA 1095-C AIR XML Linter', version, informationUri: 'https://github.com/xiaomo945/irs-aca-1095c-xml-linter' } },
      results: findings.map((f) => ({
        ruleId: f.ruleId,
        level: f.severity === 'HIGH' ? 'warning' : 'error',
        message: { text: f.message },
        locations: [{ physicalLocation: { artifactLocation: { uri: f.file }, region: { startLine: 1 } } }]
      }))
    }]
  };
}

module.exports = { validateAcaText, maskSsnLast4, toSarif, FPL_2026_MAX_CENTS };
