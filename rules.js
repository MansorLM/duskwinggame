/*
 * Duskwing rules engine.
 * Pure game logic: no DOM and no networking, so it runs in a browser or in Node.
 *
 * A card is either   { id, s: 0-3, v: 1-13 }   (a suit card)
 * or                 { id, k: 'sorcerer' | 'fool' }   (a special)
 */
(function (root) {
  'use strict';

  const SUITS = ['Flame', 'Blade', 'Elixir', 'Crown'];
  const MAX_VALUE = 13;
  const COPIES_OF_EACH_SPECIAL = 4;
  const DECK_SIZE = SUITS.length * MAX_VALUE + 2 * COPIES_OF_EACH_SPECIAL; // 60
  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 6;

  // ---------- Deck ----------

  function makeDeck() {
    const deck = [];
    for (let s = 0; s < SUITS.length; s++) {
      for (let v = 1; v <= MAX_VALUE; v++) deck.push({ id: s + '-' + v, s, v });
    }
    for (let i = 1; i <= COPIES_OF_EACH_SPECIAL; i++) {
      deck.push({ id: 'sorcerer-' + i, k: 'sorcerer' });
      deck.push({ id: 'fool-' + i, k: 'fool' });
    }
    return deck;
  }

  // Fisher-Yates shuffle
  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function sortHand(hand) {
    const rank = c => (c.k ? 1000 + (c.k === 'fool' ? 1 : 0) : c.s * 100 + c.v);
    return hand.sort((a, b) => rank(a) - rank(b));
  }

  // Hands grow by one card a round: 1 2 3 ... until the deck or the chosen length runs out
  function handSizes(longest, playerCount) {
    const rounds = Math.min(longest, Math.floor(DECK_SIZE / playerCount));
    return Array.from({ length: rounds }, (_, i) => i + 1);
  }

  // ---------- Tricks ----------

  /*
   * Work out a trick from the cards played so far.
   * Returns { winner: index into trick, led: suit that must be followed, or null }
   *
   * Fools never set the suit. If a Sorcerer comes before any suit card,
   * there is no suit to follow for the whole trick.
   */
  function resolveTrick(trick, trump) {
    const cards = trick.map(t => t.card);
    const opener = cards.find(c => c.k !== 'fool');
    const led = opener && !opener.k ? opener.s : null;

    const sorcerer = cards.findIndex(c => c.k === 'sorcerer');
    if (sorcerer >= 0) return { winner: sorcerer, led }; // the first Sorcerer wins

    const trumpPlayed = trump !== null && cards.some(c => c.s === trump);
    const winningSuit = trumpPlayed ? trump : led;
    let winner = 0; // all Fools: the first one takes it
    let best = 0;
    cards.forEach((c, i) => {
      if (!c.k && c.s === winningSuit && c.v > best) {
        best = c.v;
        winner = i;
      }
    });
    return { winner, led };
  }

  function legalCards(hand, trick, trump) {
    const { led } = resolveTrick(trick, trump);
    if (led === null || !hand.some(c => c.s === led)) return hand.slice();
    return hand.filter(c => c.k || c.s === led);
  }

  // ---------- Game flow ----------

  function createGame(players, longest) {
    const g = {
      players: players.map(p => ({ name: p.name, score: 0 })),
      sizes: handSizes(longest, players.length),
      round: -1,
      dealer: Math.floor(Math.random() * players.length),
      history: []
    };
    startRound(g);
    return g;
  }

  function startRound(g) {
    const n = g.players.length;
    g.round++;
    g.dealer = (g.dealer + 1) % n;
    const deck = shuffle(makeDeck());
    const size = g.sizes[g.round];
    g.hands = g.players.map(() => sortHand(deck.splice(0, size)));
    g.trumpCard = deck.pop() || null; // nothing left to turn over when the whole deck is dealt
    g.trump = g.trumpCard && !g.trumpCard.k ? g.trumpCard.s : null;
    g.bids = Array(n).fill(null);
    g.taken = Array(n).fill(0);
    g.trick = [];
    // A turned-up Sorcerer lets the dealer name the trump suit before anyone bids
    const dealerPicks = g.trumpCard !== null && g.trumpCard.k === 'sorcerer';
    g.phase = dealerPicks ? 'trump' : 'bid';
    g.turn = dealerPicks ? g.dealer : (g.dealer + 1) % n;
  }

  // chooseTrump / bid / play return true if the move was legal, false if it was ignored
  function chooseTrump(g, seat, suit) {
    if (g.phase !== 'trump' || g.turn !== seat) return false;
    if (!Number.isInteger(suit) || suit < 0 || suit >= SUITS.length) return false;
    g.trump = suit;
    g.phase = 'bid';
    g.turn = (g.dealer + 1) % g.players.length;
    return true;
  }

  // Bids are made aloud, in turn, starting left of the dealer
  function bid(g, seat, amount) {
    if (g.phase !== 'bid' || g.turn !== seat) return false;
    if (!Number.isInteger(amount) || amount < 0 || amount > g.sizes[g.round]) return false;
    g.bids[seat] = amount;
    g.turn = (g.turn + 1) % g.players.length; // after the last bid this is left of the dealer, who leads
    if (g.bids.every(b => b !== null)) g.phase = 'play';
    return true;
  }

  function play(g, seat, cardId) {
    if (g.phase !== 'play' || g.turn !== seat) return false;
    const hand = g.hands[seat];
    const card = legalCards(hand, g.trick, g.trump).find(c => c.id === cardId);
    if (!card) return false;
    hand.splice(hand.indexOf(card), 1);
    g.trick.push({ seat, card });
    if (g.trick.length === g.players.length) g.phase = 'trickEnd';
    else g.turn = (g.turn + 1) % g.players.length;
    return true;
  }

  // Collect the finished trick, then carry on or score the round
  function finishTrick(g) {
    if (g.phase !== 'trickEnd') return;
    const winnerSeat = g.trick[resolveTrick(g.trick, g.trump).winner].seat;
    g.taken[winnerSeat]++;
    g.trick = [];
    g.turn = winnerSeat;
    if (g.hands[0].length > 0) g.phase = 'play';
    else scoreRound(g);
  }

  // Exact: 20, plus 10 per trick. Otherwise lose 10 for each trick over or under.
  function roundScore(called, taken) {
    return called === taken ? 20 + 10 * taken : -10 * Math.abs(called - taken);
  }

  function scoreRound(g) {
    const change = g.players.map((p, i) => {
      const points = roundScore(g.bids[i], g.taken[i]);
      p.score += points;
      return points;
    });
    g.history.push({ size: g.sizes[g.round], bids: g.bids, taken: g.taken, change });
    g.phase = g.round + 1 < g.sizes.length ? 'roundEnd' : 'over';
  }

  function nextRound(g) {
    if (g.phase === 'roundEnd') startRound(g);
  }

  // ---------- What one player is allowed to see ----------

  function viewFor(g, seat) {
    return {
      phase: g.phase,
      round: g.round,
      sizes: g.sizes,
      dealer: g.dealer,
      trump: g.trump,
      trumpCard: g.trumpCard,
      turn: g.turn,
      trick: g.trick,
      taken: g.taken,
      history: g.history,
      bids: g.bids,
      players: g.players.map((p, i) => ({ ...p, cards: g.hands[i].length })),
      hand: g.hands[seat],
      legal: g.phase === 'play' && g.turn === seat
        ? legalCards(g.hands[seat], g.trick, g.trump).map(c => c.id)
        : []
    };
  }

  // ---------- Bots ----------

  function botTrump(g, seat) {
    const weight = [0, 0, 0, 0];
    g.hands[seat].forEach(c => { if (!c.k) weight[c.s] += 5 + c.v; });
    return weight.indexOf(Math.max(...weight));
  }

  function botBid(g, seat) {
    const n = g.players.length;
    let expected = 0;
    for (const c of g.hands[seat]) {
      if (c.k === 'fool') continue;
      if (c.k === 'sorcerer') expected += 0.95;
      else if (c.s === g.trump) expected += 0.25 + 0.6 * (c.v / MAX_VALUE);
      else expected += 0.8 * Math.pow(c.v / MAX_VALUE, n);
    }
    return Math.max(0, Math.min(g.hands[seat].length, Math.round(expected)));
  }

  // How attractive a card is to win with: Sorcerers, then trumps, then high values
  function strength(card, trump) {
    if (card.k) return card.k === 'sorcerer' ? 100 : 0;
    return card.v + (card.s === trump ? 20 : 0);
  }

  function botPlay(g, seat) {
    const options = legalCards(g.hands[seat], g.trick, g.trump)
      .sort((a, b) => strength(a, g.trump) - strength(b, g.trump));
    const wins = card => {
      const after = g.trick.concat({ seat, card });
      return after[resolveTrick(after, g.trump).winner].seat === seat;
    };
    const wantsTrick = g.taken[seat] < g.bids[seat];
    const last = options.length - 1;
    if (g.trick.length === 0) return options[wantsTrick ? last : 0].id;

    const winning = options.filter(wins);
    const losing = options.filter(c => !wins(c));
    if (wantsTrick) {
      if (!winning.length) return options[0].id;
      const playingLast = g.trick.length === g.players.length - 1;
      return winning[playingLast ? 0 : winning.length - 1].id;
    }
    return (losing.length ? losing[losing.length - 1] : options[0]).id;
  }

  const api = {
    SUITS, MIN_PLAYERS, MAX_PLAYERS, makeDeck, handSizes, resolveTrick, legalCards,
    createGame, chooseTrump, bid, play, finishTrick, nextRound, roundScore, viewFor, botTrump, botBid, botPlay
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rules = api;
})(typeof window !== 'undefined' ? window : globalThis);
