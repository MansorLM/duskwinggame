/*
 * Duskwing rules engine.
 * Pure game logic: no DOM and no networking, so it runs in a browser or in Node.
 *
 * A card is either   { id, s: 0-3, v: 1-12 }   (a moth: suit and value)
 * or                 { id, k: 'eclipse' | 'echo' }   (a special)
 */
(function (root) {
  'use strict';

  const SUITS = ['Ember', 'Fern', 'Tide', 'Rose'];
  const MAX_VALUE = 12;
  const COPIES_OF_EACH_SPECIAL = 3;
  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 6;

  // ---------- Deck ----------

  function makeDeck() {
    const deck = [];
    for (let s = 0; s < SUITS.length; s++) {
      for (let v = 1; v <= MAX_VALUE; v++) deck.push({ id: s + '-' + v, s, v });
    }
    for (let i = 1; i <= COPIES_OF_EACH_SPECIAL; i++) {
      deck.push({ id: 'eclipse-' + i, k: 'eclipse' });
      deck.push({ id: 'echo-' + i, k: 'echo' });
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
    const rank = c => (c.k ? 1000 + (c.k === 'echo' ? 1 : 0) : c.s * 100 + c.v);
    return hand.sort((a, b) => rank(a) - rank(b));
  }

  // Hand sizes climb to a peak, then come back down: 1 2 3 4 3 2 1
  function handSizes(peak, playerCount) {
    const deckSize = SUITS.length * MAX_VALUE + 2 * COPIES_OF_EACH_SPECIAL;
    const top = Math.min(peak, Math.floor((deckSize - 1) / playerCount));
    const sizes = [];
    for (let n = 1; n <= top; n++) sizes.push(n);
    for (let n = top - 1; n >= 1; n--) sizes.push(n);
    return sizes;
  }

  // ---------- Tricks ----------

  /*
   * Work out a trick from the cards played so far.
   * Returns { winner: index into trick, led: suit or null, flipped, as: [...] }
   * `as` holds what each card counts as (an Echo becomes the moth before it).
   */
  function resolveTrick(trick, moon) {
    let led = null;
    let flipped = false;
    let previous = null;
    const as = trick.map(({ card }) => {
      if (card.k === 'eclipse') {
        flipped = !flipped;
        return null;
      }
      if (card.k !== 'echo') previous = { s: card.s, v: card.v };
      if (previous && led === null) led = previous.s;
      return previous;
    });

    const moonPlayed = as.some(c => c && c.s === moon);
    const winningSuit = moonPlayed ? moon : led;
    let winner = 0; // nothing but specials: the leader takes it
    let best = null;
    as.forEach((c, i) => {
      if (!c || c.s !== winningSuit) return;
      // "=" matters: an Echo beats the card it copied
      const better = best === null || (flipped ? c.v <= best : c.v >= best);
      if (better) {
        best = c.v;
        winner = i;
      }
    });
    return { winner, led, flipped, as };
  }

  function legalCards(hand, trick, moon) {
    const { led } = resolveTrick(trick, moon);
    if (led === null || !hand.some(c => c.s === led)) return hand.slice();
    return hand.filter(c => c.k || c.s === led);
  }

  // ---------- Game flow ----------

  function createGame(players, peak) {
    const g = {
      players: players.map(p => ({ name: p.name, score: 0, streak: 0 })),
      sizes: handSizes(peak, players.length),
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
    g.moonCard = deck.pop();
    g.moon = g.moonCard.k ? null : g.moonCard.s;
    g.bids = Array(n).fill(null);
    g.taken = Array(n).fill(0);
    g.trick = [];
    g.turn = (g.dealer + 1) % n;
    g.phase = 'bid';
  }

  // bid / play return true if the move was legal, false if it was ignored
  function bid(g, seat, amount) {
    if (g.phase !== 'bid' || g.bids[seat] !== null) return false;
    if (!Number.isInteger(amount) || amount < 0 || amount > g.sizes[g.round]) return false;
    g.bids[seat] = amount;
    if (g.bids.every(b => b !== null)) g.phase = 'play';
    return true;
  }

  function play(g, seat, cardId) {
    if (g.phase !== 'play' || g.turn !== seat) return false;
    const hand = g.hands[seat];
    const card = legalCards(hand, g.trick, g.moon).find(c => c.id === cardId);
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
    const winnerSeat = g.trick[resolveTrick(g.trick, g.moon).winner].seat;
    g.taken[winnerSeat]++;
    g.trick = [];
    g.turn = winnerSeat;
    if (g.hands[0].length > 0) g.phase = 'play';
    else scoreRound(g);
  }

  // On target: 5 + 3 per trick + 2 per earlier hit in a row (max +6). Off: -2 per trick off.
  function roundScore(called, taken, streak) {
    if (called !== taken) return -2 * Math.abs(called - taken);
    return 5 + 3 * taken + Math.min(6, 2 * streak);
  }

  function scoreRound(g) {
    const change = g.players.map((p, i) => {
      const points = roundScore(g.bids[i], g.taken[i], p.streak);
      p.streak = g.bids[i] === g.taken[i] ? p.streak + 1 : 0;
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
    const calling = g.phase === 'bid';
    return {
      phase: g.phase,
      round: g.round,
      sizes: g.sizes,
      dealer: g.dealer,
      moon: g.moon,
      moonCard: g.moonCard,
      turn: g.turn,
      trick: g.trick,
      taken: g.taken,
      history: g.history,
      hasBid: g.bids.map(b => b !== null),
      bids: g.bids.map((b, i) => (calling && i !== seat ? null : b)),
      players: g.players.map((p, i) => ({ ...p, cards: g.hands[i].length })),
      hand: g.hands[seat],
      legal: g.phase === 'play' && g.turn === seat
        ? legalCards(g.hands[seat], g.trick, g.moon).map(c => c.id)
        : []
    };
  }

  // ---------- Bots ----------

  function botBid(g, seat) {
    const n = g.players.length;
    let expected = 0;
    for (const c of g.hands[seat]) {
      if (c.k === 'eclipse') continue;
      if (c.k === 'echo') expected += 0.4;
      else if (c.s === g.moon) expected += 0.35 + 0.6 * (c.v / MAX_VALUE);
      else expected += Math.pow(c.v / MAX_VALUE, n);
    }
    return Math.max(0, Math.min(g.hands[seat].length, Math.round(expected)));
  }

  // How attractive a card is to win with: moon moths first, then high values
  function strength(card, moon) {
    if (card.k) return card.k === 'echo' ? 10 : 0;
    return card.v + (card.s === moon ? 20 : 0);
  }

  function botPlay(g, seat) {
    const options = legalCards(g.hands[seat], g.trick, g.moon)
      .sort((a, b) => strength(a, g.moon) - strength(b, g.moon));
    const wins = card => {
      const after = g.trick.concat({ seat, card });
      return after[resolveTrick(after, g.moon).winner].seat === seat;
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
    createGame, bid, play, finishTrick, nextRound, roundScore, viewFor, botBid, botPlay
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rules = api;
})(typeof window !== 'undefined' ? window : globalThis);
