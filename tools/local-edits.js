#!/usr/bin/env node
/* Small edits to the upstream site that are safer as find-and-replace than
 * as patches: each looks for one exact pattern, and says so when it's gone.
 *
 *   node tools/local-edits.js <site folder>
 *
 * Meant for a fresh upstream copy: a second run finds its own edits and
 * reports them as gone.
 * Prints a Markdown summary (used in the GitHub Actions job summary).
 * Exits 0 when every edit applied, 2 when some no longer fit upstream (the
 * site is still built with the rest). */
'use strict';

const fs = require('fs');
const path = require('path');

const site = process.argv[2] || '.';

// Each edit: the file, a regular expression that must match exactly once,
// and the replacement (a string or a function of the match).
const EDITS = [
  {
    name: 'Log read 4 times a second',
    file: 'js/capture.js',
    re: /const POLL_MS = \d+;.*/,
    to: 'const POLL_MS = 250; // local build: a move reaches the page sooner',
  },
  {
    name: 'Page text: 4 times a second',
    file: 'follow.html',
    re: /<p>Once a second, the follower checks/,
    to: '<p>Four times a second, the follower checks',
  },
  {
    // The local build compares tiny copies of the window, so the player
    // agrees to this page again. Upstream's number + 100: an upstream bump
    // still asks again, and the two never collide.
    name: 'Agreement version: upstream + 100',
    file: 'js/capture.js',
    re: /const CONSENT_VERSION = (\d+);/,
    to: (m, n) => (Number(n) >= 100 ? m : `const CONSENT_VERSION = ${Number(n) + 100}; // local build: upstream's ${n} + 100`),
  },
  {
    // Boards this build shares carry "-nk" after the version tag, so the
    // odds study can tell them from upstream's own pages. The collector
    // takes up to 24 characters of [A-Za-z0-9_.-].
    name: 'Shared boards tagged -nk',
    file: 'js/live.js',
    re: /return m \? m\[1\] : '';/,
    to: "return m ? `${m[1]}-nk`.slice(0, 24) : ''; // local build",
  },
  {
    // The live check builds the same settings object for every move of
    // every playout. Cached per profile: 13-16% more playouts, same results
    // (measured 2026-10-18; nothing changes the object after).
    name: 'Live check: settings cached',
    file: 'js/solver.js',
    re: /const withDefaults = \(p\) => Object\.assign\(\{\}, DEFAULTS, p \|\| \{\}\);/,
    to: [
      '// local build: cached per profile, the same object for every move.',
      '  const DEFAULTS_OF = new WeakMap();',
      '  const withDefaults = (p) => {',
      '    if (!p) return Object.assign({}, DEFAULTS);',
      '    let v = DEFAULTS_OF.get(p);',
      '    if (!v) DEFAULTS_OF.set(p, (v = Object.assign({}, DEFAULTS, p)));',
      '    return v;',
      '  };',
    ].join('\n'),
  },
  {
    // Rewards profile retuned on 2026-10-19 (strategy lab train, then a
    // head-to-head on 1,000,000 fresh prisons, seed H2H, rewards on):
    // 4.6955 +/- 0.0044 Rainbows a run against 4.6735 for the PC's own
    // tuning, and about 4.62 for upstream's weights. Only matches upstream's
    // current weights, so an upstream retune drops this edit and says so.
    name: 'Rewards profile: retuned weights',
    file: 'js/solver.js',
    re: /rewards: \{ tierBase: 3, rainbowMult: 1\.5, wOpen: 1\.5, wNow: 0\.844, wWalk: 0\.75, wStep: 0\.5, wChain: 6, wStair: 0\.25, swapMaxTier: 3, minDevour: 0, execMargin: 0, acceptChain: true, wCrow: 1,/,
    to: 'rewards: { tierBase: 2.5, rainbowMult: 1.125, wOpen: 1.125, wNow: 0.844, wWalk: 0.938, wStep: 0.5, wChain: 9, wStair: 0.25, swapMaxTier: 3, minDevour: 0, execMargin: -5, acceptChain: true, wCrow: 4, /* local build: retuned 2026-10-19 */',
  },
];

const rows = [];
let missed = 0;
const sources = {};
for (const e of EDITS) {
  const file = path.join(site, e.file);
  if (!(e.file in sources)) sources[e.file] = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const src = sources[e.file];
  const all = src === null ? [] : src.match(new RegExp(e.re.source, 'g')) || [];
  if (all.length !== 1) {
    missed += 1;
    rows.push(`- ❌ ${e.name}: ${src === null ? `${e.file} is gone` : all.length ? `matches ${all.length} places in ${e.file}` : `no longer found in ${e.file}`}, left out`);
    continue;
  }
  sources[e.file] = src.replace(e.re, typeof e.to === 'function' ? e.to : () => e.to);
  rows.push(`- ✅ ${e.name}`);
}
for (const [f, src] of Object.entries(sources)) if (src !== null) fs.writeFileSync(path.join(site, f), src);

console.log('### Local edits\n');
console.log(rows.join('\n'));
console.log('');
process.exit(missed ? 2 : 0);
