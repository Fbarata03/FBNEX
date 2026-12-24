// Every sentence the dashboard shows has its Portuguese translation (apps/dashboard/src/i18n.js), so a
// Portuguese visitor never meets English text. The code is written in English; this test fails when a
// new sentence is added without its Portuguese line.
// Run: node --test tests/i18n/dashboard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'dashboard', 'src');
const read = (f) => readFileSync(join(DIR, f), 'utf8');
const i18n = read('i18n.js');
const literal = (start, end) => {
  const from = i18n.indexOf(start);
  const to = i18n.indexOf(end, from);
  return Function(`return ${i18n.slice(from + start.length - 1, to + end.length - 1)}`)();
};
const PT = literal('const PT = {', '\n};');
const PATTERNS = literal('const PT_PATTERNS = [', '\n];');
const translated = (s) => s in PT || PATTERNS.some(([re]) => re.test(s));

// The guide has its own English and Portuguese sections; brand names stay as they are.
const pages = read('pages.js');
const guideTitles = new Set([...pages.matchAll(/^\s*\['([^']+)', `/gm)].map((m) => m[1]));
const BRANDS = new Set(['MongoDB Atlas', 'Redis (Upstash, Redis Cloud)']);

test('every sentence shown in the dashboard has a Portuguese translation', () => {
  const missing = [];
  for (const file of ['pages.js', 'app.js', 'components.js', 'auth.js', 'oauth.js', 'health.js']) {
    for (const m of read(file).matchAll(/(['`])((?:(?!\1)[^\\\n]|\\.){12,}?)\1/g)) {
      const s = m[2].replace(/\\'/g, "'");
      if (m[1] === '`' && s.includes('${')) continue; // built from parts: translated by a pattern at run time
      if (/<[a-z]|=>|https?:|\.(js|css|png|html)\b|^#|^[a-z0-9_-]+$|^[A-Z0-9_]+$|select=|^\.|\bdata-|\bclass=/.test(s)) continue;
      if (!/^[A-Z]/.test(s) || !/ /.test(s)) continue;
      if (guideTitles.has(s) || BRANDS.has(s) || translated(s)) continue;
      missing.push(`${file}: ${s}`);
    }
  }
  assert.deepEqual(missing, [], `Add these to PT in apps/dashboard/src/i18n.js:\n${missing.join('\n')}`);
});

test('the Portuguese translations are not left in English', () => {
  const same = Object.entries(PT).filter(([en, pt]) => en === pt && en.split(' ').length > 3).map(([en]) => en);
  assert.deepEqual(same, []);
});
