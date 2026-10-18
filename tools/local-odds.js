#!/usr/bin/env node
/* Sets who's behind a door (tierWeights) from the live boards players share.
 *
 *   node tools/local-odds.js <site folder>
 *
 * Reads the raw boards in <site>/beta/data/raw (pulled upstream by
 * tools/live-data.js) and measures patrols that opened a sealed door, like
 * upstream's rates.json, but leaves out what skews it (review of 2026-10-18):
 *   - doors marked with a special event: Behind Closed Doors and High-Risk
 *     Convict raise the inmate (7.5% Supreme behind them against 0.9%);
 *   - the Sorting Hook and the Felon's Dog Tag, as upstream does;
 *   - reader guesses marked Check that nobody confirmed, as upstream does.
 * Supreme stays as upstream has it: the reader marks most Supremes Check, and
 * players rarely confirm them, so the boards under-count Supremes. Normal to
 * Legendary share the rest in the measured proportions.
 *
 * Not applied when:
 *   - the newest board is more than MAX_AGE_DAYS old (upstream's pull
 *     stopped; the values would freeze), or there are fewer than MIN_DOORS;
 * and never for Replace (swapWeights): its two sources disagree by up to
 * 13 points (confident screenshots against confirmed Do-it-here moves).
 *
 * Prints a Markdown summary (used as the GitHub Actions job summary).
 * Exits 0 when the odds applied or were left as upstream has them on
 * purpose, 2 when DEFAULT_PARAMS or the boards couldn't be read. */
'use strict';

const fs = require('fs');
const path = require('path');

const site = process.argv[2] || '.';
const enginePath = path.join(site, 'js', 'engine.js');
const rawDir = path.join(site, 'beta', 'data', 'raw');

const MIN_DOORS = 2000;
const MAX_AGE_DAYS = 3;
const TODAY = process.env.LOCAL_ODDS_TODAY || new Date().toISOString().slice(0, 10);
const round1 = (x) => Math.round(x * 10) / 10;

const out = [];
function done(code, msg) {
  console.log('### Live odds\n');
  if (msg) console.log(msg);
  if (out.length) console.log(out.join('\n'));
  console.log('');
  process.exit(code);
}

let src;
try {
  src = fs.readFileSync(enginePath, 'utf8');
} catch (e) {
  done(2, `❌ Not applied: can't read engine.js (${e.message}).`);
}

// DEFAULT_PARAMS' current tierWeights.
const start = src.indexOf('const DEFAULT_PARAMS = {');
const end = start >= 0 ? src.indexOf('\n  };', start) : -1;
const block = start >= 0 && end >= 0 ? src.slice(start, end) : '';
const re = /(\n\s*tierWeights:\s*)(\[[^\]]*\])(,)/;
const found = re.exec(block);
if (!found) done(2, '❌ Not applied: `tierWeights` not found in DEFAULT_PARAMS.');
let upstream = null;
try {
  upstream = JSON.parse(found[2]);
} catch (e) {
  upstream = null;
}
if (!Array.isArray(upstream) || upstream.length !== 5 || !upstream.every(Number.isFinite)) done(2, `❌ Not applied: unexpected tierWeights ${found[2]}.`);

// The boards.
let files = [];
try {
  files = fs.readdirSync(rawDir).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort();
} catch (e) {
  done(2, `❌ Not applied: no boards in beta/data/raw (${e.message}).`);
}
if (!files.length) done(2, '❌ Not applied: no boards in beta/data/raw.');
const newest = files[files.length - 1].slice(0, 10);
const age = Math.round((Date.parse(TODAY) - Date.parse(newest)) / 86400000);

const seen = new Set();
const runs = new Map();
for (const f of files) {
  for (const line of fs.readFileSync(path.join(rawDir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch (e) {
      continue;
    }
    if (!row || !row.board || seen.has(row.uid)) continue;
    seen.add(row.uid);
    const key = `${row.client}:${row.run}`;
    if (!runs.has(key)) runs.set(key, []);
    runs.get(key).push(row);
  }
}

// Patrols onto a sealed door, as tools/live-data.js finds them.
const closed = (c) => !!c && (c.kind === 'sealed' || c.kind === 'nest');
const confirmed = (row, key) => !row.via || !Array.isArray(row.via.filled) || !row.via.filled.includes(key) || (row.via.touched || []).includes(key);
const tiers = [0, 0, 0, 0, 0, 0];
let eventDoors = 0;
for (const list of runs.values()) {
  list.sort((a, b) => a.seq - b.seq);
  for (let i = 1; i < list.length; i++) {
    if (list[i].seq !== list[i - 1].seq + 1) continue;
    const A = list[i - 1].board;
    const B = list[i].board;
    if (!A.cells || !B.cells) continue;
    if (!(A.step === 'patrol' && B.day === A.day && !A.chainArmed && (A.dest || []).includes(B.warden) && B.warden !== A.warden && !B.devourUsed && !B.swapUsed && ['manage', 'event', 'choice'].includes(B.step))) continue;
    const n = B.warden;
    const door = A.cells[n];
    const now = B.cells[n];
    if (!closed(door) || !now || now.kind !== 'inmate' || !confirmed(list[i], `c${n}`)) continue;
    if ((A.tools || []).includes('hook') || (A.tools || []).includes('dogtag')) continue;
    if (door.event) {
      eventDoors += 1;
      continue;
    }
    if (now.tier >= 0 && now.tier <= 5) tiers[now.tier] += 1;
  }
}
const doors = tiers.reduce((s, x) => s + x, 0);

out.push(`Boards up to ${newest} (${age} day${age === 1 ? '' : 's'} old), ${doors.toLocaleString('en-US')} doors (${eventDoors.toLocaleString('en-US')} with an event left out).`);
out.push('');
out.push('| Rarity | Doors | Measured | Upstream | This build |');
out.push('| --- | ---: | ---: | ---: | ---: |');

const supreme = upstream[4];
const lower = tiers.slice(0, 4);
const lowerSum = lower.reduce((s, x) => s + x, 0);
const mine = lowerSum ? [...lower.map((x) => round1(((100 - supreme) * x) / lowerSum)), supreme] : upstream;
const names = ['Normal', 'Magic', 'Rare', 'Legendary', 'Supreme'];

let why = '';
if (!Number.isFinite(age)) why = `can't tell how old the boards are (${newest})`;
else if (age > MAX_AGE_DAYS) why = `the newest board is ${age} days old (upstream's pull has stopped?), more than ${MAX_AGE_DAYS}`;
else if (doors < MIN_DOORS) why = `only ${doors} doors (need ${MIN_DOORS})`;
const apply = !why;
const used = apply ? mine : upstream;
names.forEach((name, t) => out.push(`| ${name} | ${tiers[t]} | ${doors ? ((100 * tiers[t]) / doors).toFixed(1) : '-'}% | ${upstream[t]} | ${used[t]}${t === 4 && apply ? ' (upstream)' : ''} |`));
out.push('');
out.push('Replace (`swapWeights`): left as upstream has it, as its sources disagree.');

if (!apply) {
  // A warning on the GitHub Actions run, so it's seen without failing it.
  if (process.env.GITHUB_ACTIONS) console.error(`::warning::Live odds not applied: ${why}.`);
  done(0, `⚠️ **Not applied:** ${why}. The site uses upstream's odds.\n`);
}
const after = `[${mine.join(', ')}]`;
if (after === found[2]) done(0, '✅ Unchanged: upstream already has these odds.\n');
src = src.slice(0, start) + block.replace(re, `$1${after}$3`) + src.slice(end);
fs.writeFileSync(enginePath, src);
done(0, `✅ **Applied:** tierWeights ${found[2]} → ${after}.\n`);
