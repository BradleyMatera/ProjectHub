'use strict';

const fs = require('fs');
const path = require('path');

const TARGET = path.resolve(__dirname, '..', 'data', 'recruiter-knowledge.json');
const PHONE_RE = /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}/g;

function normalizePhoneDigits(value) {
  return String(value || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
}

function scrubString(value, keyName = '') {
  const result = String(value).replace(PHONE_RE, '[phone withheld]').replace(/[w.+-]+@gmail.com/gi, '[email withheld]');
  return { value: result, changed: result !== value };
}

function scrubValue(value, keyName = '', stats = { replacements: 0 }) {
  if (typeof value === 'string') {
    const scrubbed = scrubString(value, keyName);
    if (scrubbed.changed) stats.replacements += 1;
    return scrubbed.value;
  }

  if (Array.isArray(value)) {
    return value.map(item => scrubValue(item, keyName, stats));
  }

  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      value[key] = scrubValue(child, key, stats);
    }
  }

  return value;
}

function assertNoDisallowedPhones(value, pathParts = []) {
  if (typeof value === 'string') {
    const matches = value.match(PHONE_RE) || [];
    if (matches.length) throw new Error('Disallowed public phone remains');
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((child, index) => assertNoDisallowedPhones(child, [...pathParts, index]));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      assertNoDisallowedPhones(child, [...pathParts, key]);
    }
  }
}

function main() {
  const original = fs.readFileSync(TARGET, 'utf8');
  const knowledge = JSON.parse(original);
  const stats = { replacements: 0 };
  const scrubbed = scrubValue(knowledge, '', stats);
  assertNoDisallowedPhones(scrubbed);
  fs.writeFileSync(TARGET, `${JSON.stringify(scrubbed, null, 2)}\n`, 'utf8');
  console.log(`contact privacy: PASS (${stats.replacements} disallowed phone field/text replacement${stats.replacements === 1 ? '' : 's'})`);
}

if (require.main === module) main();

module.exports = {
  normalizePhoneDigits,
  scrubString,
  scrubValue,
  assertNoDisallowedPhones
};
