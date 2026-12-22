// Run with: node test.js
const assert = require('assert');
const R = require('./rules.js');

const card = (s, v) => ({ id: s + '-' + v, s, v });
const sorcerer = n => ({ id: 'sorcerer-' + n, k: 'sorcerer' });
const fool = n => ({ id: 'fool-' + n, k: 'fool' });
const asTrick = cards => cards.map((c, seat) => ({ seat, card: c }));
const winner = (trump, ...cards) => R.resolveTrick(asTrick(cards), trump).winner;

// Deck and hand sizes
assert.strictEqual(R.makeDeck().length, 60);
assert.strictEqual(new Set(R.makeDeck().map(c => c.id)).size, 60);
assert.deepStrictEqual([2, 3, 4, 5, 6].map(n => R.handSizes(20, n).length), [20, 20, 15, 12, 10]);
assert.deepStrictEqual(R.handSizes(5, 4), [1, 2, 3, 4, 5]);

// Tricks (0 Flame, 1 Blade, 2 Elixir, 3 Crown)
assert.strictEqual(winner(null, card(0, 5), card(0, 9), card(1, 13)), 1, 'highest of the suit led');
assert.strictEqual(winner(1, card(0, 5), card(0, 13), card(1, 1)), 2, 'trump beats the suit led');
assert.strictEqual(winner(1, card(0, 5), card(1, 4), card(1, 9)), 2, 'highest trump wins');
assert.strictEqual(winner(1, card(1, 13), sorcerer(1), sorcerer(2)), 1, 'first Sorcerer wins');
assert.strictEqual(winner(null, fool(1), card(2, 3), card(0, 9)), 1, 'suit card after a Fool sets the suit');
assert.strictEqual(winner(null, fool(1), fool(2), fool(3)), 0, 'all Fools: first wins');

// Following suit
const hand = [card(0, 2), card(1, 3), fool(1), sorcerer(1)];
const ids = (...cards) => R.legalCards(hand, asTrick(cards), null).map(c => c.id);
assert.deepStrictEqual(ids(card(0, 8)), ['0-2', 'fool-1', 'sorcerer-1'], 'follow, or play a special');
assert.strictEqual(ids(card(3, 8)).length, 4, 'cannot follow: anything');
assert.strictEqual(ids(fool(2)).length, 4, 'Fool led: no suit yet');
assert.deepStrictEqual(ids(fool(2), card(1, 8)), ['1-3', 'fool-1', 'sorcerer-1']);
assert.strictEqual(ids(sorcerer(2), card(0, 8)).length, 4, 'Sorcerer led: no suit all trick');
assert.strictEqual(ids(card(0, 8), sorcerer(2)).length, 3, 'suit led first still binds');

// Scoring
assert.strictEqual(R.roundScore(0, 0), 20);
assert.strictEqual(R.roundScore(2, 2), 40);
assert.strictEqual(R.roundScore(3, 1), -20);
assert.strictEqual(R.roundScore(0, 2), -20);

// Whole games played by bots
let hits = 0, calls = 0, picks = 0;
for (let n = R.MIN_PLAYERS; n <= R.MAX_PLAYERS; n++) {
  for (const longest of [5, 10, 20]) {
    for (let run = 0; run < 60; run++) {
      const g = R.createGame(Array.from({ length: n }, (_, i) => ({ name: 'P' + i })), longest);
      let steps = 0;
      while (g.phase !== 'over') {
        assert(++steps < 5000, 'game got stuck');
        const wrong = (g.turn + 1) % n;
        if (g.sizes[g.round] * n === 60) assert(g.trumpCard === null && g.trump === null, 'no trump when all cards are dealt');
        if (g.phase === 'trump') {
          picks++;
          assert(g.turn === g.dealer && g.trumpCard.k === 'sorcerer');
          assert(!R.chooseTrump(g, wrong, 0) && !R.bid(g, g.turn, 0) && !R.chooseTrump(g, g.turn, 4));
          assert(R.chooseTrump(g, g.turn, R.botTrump(g, g.turn)));
          assert.strictEqual(g.turn, (g.dealer + 1) % n);
        } else if (g.phase === 'bid') {
          assert(!R.bid(g, wrong, 0), 'no bidding out of turn');
          assert(R.bid(g, g.turn, R.botBid(g, g.turn)));
          if (g.phase === 'play') assert.strictEqual(g.turn, (g.dealer + 1) % n, 'left of dealer leads');
        } else if (g.phase === 'play') {
          assert(!R.play(g, wrong, g.hands[wrong][0]?.id), 'no playing out of turn');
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
assert(picks > 0);
console.log('All checks passed. Bots made ' + Math.round(100 * hits / calls) + '% of their bids.');
