// Run with: node test.js
const assert = require('assert');
const R = require('./rules.js');

const moth = (s, v) => ({ id: s + '-' + v, s, v });
const eclipse = n => ({ id: 'eclipse-' + n, k: 'eclipse' });
const echo = n => ({ id: 'echo-' + n, k: 'echo' });
const winner = (moon, ...cards) => R.resolveTrick(cards.map((card, seat) => ({ seat, card })), moon).winner;

// Tricks (0 Ember, 1 Fern, 2 Tide, 3 Rose)
assert.strictEqual(winner(null, moth(0, 5), moth(0, 9), moth(1, 12)), 1, 'highest of led suit');
assert.strictEqual(winner(1, moth(0, 5), moth(0, 9), moth(1, 1)), 2, 'moon beats led suit');
assert.strictEqual(winner(null, moth(0, 5), moth(0, 9), eclipse(1)), 0, 'eclipse: lowest wins');
assert.strictEqual(winner(1, moth(0, 2), moth(1, 9), moth(1, 4), eclipse(1)), 2, 'eclipse: lowest moon wins');
assert.strictEqual(winner(null, moth(0, 5), eclipse(1), eclipse(2), moth(0, 9)), 3, 'two eclipses cancel');
assert.strictEqual(winner(null, moth(0, 9), echo(1), moth(0, 3)), 1, 'echo beats its original');
assert.strictEqual(winner(null, moth(0, 9), eclipse(1), echo(1)), 2, 'echo skips an eclipse');
assert.strictEqual(winner(null, echo(1), moth(2, 3), moth(0, 9)), 1, 'empty echo does not set suit');
assert.strictEqual(winner(null, echo(1), eclipse(1), echo(2)), 0, 'all specials: leader wins');

// Following suit
const hand = [moth(0, 2), moth(1, 3), echo(1)];
const ids = trick => R.legalCards(hand, trick, null).map(c => c.id);
assert.deepStrictEqual(ids([{ seat: 0, card: moth(0, 8) }]), ['0-2', 'echo-1']);
assert.strictEqual(ids([{ seat: 0, card: moth(3, 8) }]).length, 3);
assert.strictEqual(ids([{ seat: 0, card: eclipse(1) }]).length, 3);

// Scoring
assert.strictEqual(R.roundScore(0, 0, 0), 5);
assert.strictEqual(R.roundScore(2, 2, 1), 13);
assert.strictEqual(R.roundScore(1, 1, 9), 14);
assert.strictEqual(R.roundScore(3, 1, 4), -4);

// Whole games played by bots
let hits = 0, calls = 0;
for (let n = R.MIN_PLAYERS; n <= R.MAX_PLAYERS; n++) {
  for (const peak of [4, 6, 8]) {
    for (let run = 0; run < 100; run++) {
      const g = R.createGame(Array.from({ length: n }, (_, i) => ({ name: 'P' + i })), peak);
      let steps = 0;
      while (g.phase !== 'over') {
        assert(++steps < 5000, 'game got stuck');
        if (g.phase === 'bid') {
          const view = R.viewFor(g, 0);
          assert(view.bids.slice(1).every(b => b === null), 'calls stay secret');
          for (let s = 0; s < n; s++) assert(R.bid(g, s, R.botBid(g, s)));
        } else if (g.phase === 'play') {
          assert(!R.play(g, (g.turn + 1) % n, g.hands[(g.turn + 1) % n][0]?.id), 'no playing out of turn');
          assert(R.play(g, g.turn, R.botPlay(g, g.turn)));
        } else if (g.phase === 'trickEnd') R.finishTrick(g);
        else R.nextRound(g);
      }
      g.history.forEach(r => {
        assert.strictEqual(r.taken.reduce((a, b) => a + b), r.size);
        r.bids.forEach((b, i) => { calls++; if (b === r.taken[i]) hits++; });
      });
    }
  }
}
console.log('All checks passed. Bots hit ' + Math.round(100 * hits / calls) + '% of their calls.');
