#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const rules = require('./acaRules');

const filePath = process.argv[2];
if (!filePath || !fs.existsSync(filePath)) {
  console.error('Usage: node src/cli.js <1095c.xml|roster.csv>');
  process.exit(1);
}
const res = rules.validateAcaText(fs.readFileSync(filePath, 'utf8'), filePath);
console.log(JSON.stringify(res, null, 2));
if (!res.valid) process.exit(1);
