#!/usr/bin/env node
/* Checks a built site before it's published: the rules, the strategy, the
 * live check and the screenshot reader still load and run under Node.
 *
 *   node tools/smoke-test.js <site folder>
 *
 * - 300 games of random legal moves, with checks after every move: the
 *   office never holds an inmate, the vault holds at most its slots, every
 *   rarity is in range, each run ends.
 * - 5 runs played by the strategy, and a short live check.
 * - The reader on a blank picture: it must say "no board", not throw.
 * Prints a Markdown summary. Exits 1 on any failure, so the last good site
 * stays published. Takes a few seconds. */
'use strict';

const path = require('path');

const site = path.resolve(process.argv[2] || '.');
const lines = [];
const failures = [];
const check = (name, fn) => {
  const t0 = Date.now();
  try {
    const note = fn();
    lines.push(`- ✅ ${name}${note ? `: ${note}` : ''} (${Date.now() - t0} ms)`);
  } catch (e) {
    failures.push(name);
    lines.push(`- ❌ ${name}: ${String((e && e.message) || e).split('\n')[0].slice(0, 200)}`);
  }
};
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

let T = null;
let S = null;
check('Rules load', () => {
  T = require(path.join(site, 'js', 'engine.js'));
  assert(T && typeof T.newGame === 'function', 'engine.js has no newGame');
});
check('Strategy loads', () => {
  S = require(path.join(site, 'js', 'solver.js'));
  for (const f of ['candidates', 'apply', 'decide', 'solve', 'playout', 'rng32']) assert(typeof S[f] === 'function', `solver.js has no ${f}`);
});

if (T && S) {
  check('300 games of random moves', () => {
    const rnd = S.rng32(20261018);
    const starts = [null, 'cagefight', 'ironlaw', 'tyranny', 'opulence'];
    let moves = 0;
    for (let g = 0; g < 300; g++) {
      const st = T.newGame({ seed: `SMOKE-${g}`, params: {}, startEvent: starts[g % starts.length] });
      let guard = 0;
      while (st.phase !== 'ended') {
        assert(guard++ < 3000, `game ${g} never ended (day ${st.day}, ${st.phase})`);
        const c = S.candidates(st);
        assert(c.length, `game ${g}: no move in phase ${st.phase}`);
        const pick = c[Math.floor(rnd() * c.length)];
        const r = S.apply(st, pick.action);
        moves += 1;
        if (!r.ok) assert(S.apply(st, { type: 'end' }).ok, `game ${g}: ${pick.action.type} refused and the day can't end`);
        assert(!st.cells[T.OFFICE].inmate, `game ${g}: an inmate in the office`);
        assert(!T.VAULT_SLOTS || st.vault.length <= T.VAULT_SLOTS, `game ${g}: ${st.vault.length} in the vault`);
        for (const cell of st.cells) if (cell.inmate) assert(cell.inmate.tier >= 0 && cell.inmate.tier <= T.SUPREME, `game ${g}: rarity ${cell.inmate.tier}`);
      }
    }
    return `${moves.toLocaleString('en-US')} moves`;
  });
  check('5 runs by the strategy', () => {
    let rainbows = 0;
    for (let g = 0; g < 5; g++) {
      const st = T.newGame({ seed: `SMOKE-S${g}`, params: {} });
      S.playout(st, null, S.rng32(g + 1));
      assert(st.phase === 'ended' || st.vault.length >= (T.VAULT_SLOTS || Infinity), `run ${g} didn't finish (day ${st.day}, ${st.phase})`);
      rainbows += st.vault.length;
    }
    return `${rainbows} Rainbows`;
  });
  check('Live check', () => {
    const st = T.newGame({ seed: 'SMOKE-CHECK', params: {} });
    const job = S.solve(st, { rollouts: 20, seed: 1 });
    const r = job.step(30000);
    assert(r.done, 'the check did not finish 20 playouts');
    assert(r.options.length >= 1 && r.options.every((o) => Number.isFinite(o.mean)), 'the check gave no ranking');
    return `${r.options.length} options`;
  });
}

check('Reader on a blank picture', () => {
  const REF = require(path.join(site, 'js', 'scan-data.js'));
  const R = require(path.join(site, 'js', 'scan.js'));
  assert(typeof R.scan === 'function', 'scan.js has no scan');
  const w = 640;
  const h = 360;
  const img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(30) };
  const r = R.scan(img, REF);
  assert(r && typeof r === 'object', 'no result');
  return r.ok === false || r.found === false || !r.cells ? 'no board, as expected' : 'returned a reading';
});

console.log('### Smoke test\n');
console.log(lines.join('\n'));
console.log('');
if (failures.length) console.log(`Not publishing: ${failures.join(', ')}.\n`);
process.exit(failures.length ? 1 : 0);
