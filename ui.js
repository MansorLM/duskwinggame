/* Duskwing screens. Draws whatever view the room sends and passes clicks back. */
(function () {
  'use strict';

  const app = document.getElementById('app');
  const statusBar = document.getElementById('status');
  const rulesDialog = document.getElementById('rules');
  const scoresDialog = document.getElementById('scores');
  const SUIT_CLASS = ['fire', 'blade', 'elixir', 'crown'];

  let room = null;
  let view = null;
  let lastTrickKey = '';

  // ---------- Small helpers ----------

  // h('p', { class: 'x', onclick: fn }, 'text', childNode). Text is never parsed as HTML.
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
    return el;
  }

  // Swap the screen's contents and keep keyboard focus where it was
  function show(...nodes) {
    const active = document.activeElement;
    const key = active && active.dataset ? active.dataset.key : null;
    app.replaceChildren(...nodes);
    if (key) {
      const same = app.querySelector('[data-key="' + CSS.escape(key) + '"]');
      if (same) same.focus({ preventScroll: true });
    }
  }

  const remember = {
    get() { try { return localStorage.getItem('duskwing-name') || ''; } catch (e) { return ''; } },
    set(name) { try { localStorage.setItem('duskwing-name', name); } catch (e) { /* private mode */ } }
  };
  const signed = n => (n > 0 ? '+' + n : n < 0 ? '\u2212' + -n : '0');
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  // ---------- Card art (every shape is drawn here) ----------

  // "hole" shapes are filled with the card's own color, so they read as cut-outs
  const EMBLEMS = [
    '<path d="M2 -46C10 -26 32 -14 32 14C32 33 17 45 0 45C-17 45 -32 33 -32 14C-32 1 -25 -8 -19 -20C-15 -10 -10 -7 -6 -12C1 -21 -4 -33 2 -46Z"/>' +
      '<path class="hole" d="M0 38C-11 38 -16 29 -13 19C-11 11 -2 7 0 -5C7 8 14 14 14 24C14 32 9 38 0 38Z"/>',
    '<g transform="rotate(38)"><path d="M0 -52L8 -39V14H-8V-39Z"/><path class="hole" d="M-1.2 -36H1.2V8H-1.2Z"/>' +
      '<rect x="-23" y="14" width="46" height="8" rx="4"/><rect x="-4" y="22" width="8" height="16"/><circle cy="42" r="7"/></g>',
    '<path d="M-12 -45H12V-36H8V-14L32 25C37 35 31 43 21 43H-21C-31 43 -37 35 -32 25L-8 -14V-36H-12Z"/>' +
      '<path class="hole" d="M-3 -34H3V-11L12 5H-12L-3 -11Z"/><circle class="hole" cx="-9" cy="26" r="5"/><circle class="hole" cx="9" cy="20" r="3.5"/><circle class="hole" cx="12" cy="33" r="2.5"/>',
    '<path d="M-34 22L-41 -16L-20 3L0 -30L20 3L41 -16L34 22Z"/><rect x="-34" y="27" width="68" height="10" rx="2"/>' +
      '<circle cx="-41" cy="-21" r="6"/><circle cy="-36" r="7"/><circle cx="41" cy="-21" r="6"/><path class="hole" d="M0 -6L8 6L0 18L-8 6Z"/>'
  ];

  function svg(inner, cls) {
    const holder = document.createElement('template');
    holder.innerHTML = '<svg class="' + cls + '" viewBox="-50 -50 100 100" aria-hidden="true">' + inner + '</svg>';
    return holder.content.firstChild;
  }

  const emblem = suit => svg(EMBLEMS[suit], 'art');
  const sorcererArt = () => svg('<path d="M-27 24C-18 2 -12 -24 17 -47C12 -30 20 -4 27 24Z"/><ellipse cy="30" rx="46" ry="11"/>' +
    '<path class="hole" d="M2 -17L5.5 -7L16 -7L7.6 -0.6L10.7 9.6L2 3.5L-6.7 9.6L-3.6 -0.6L-12 -7L-1.5 -7Z"/>', 'art');
  const foolArt = () => svg('<path d="M-27 24V5C-30 -7 -37 -6 -42 5C-46 -24 -20 -34 -9 -14L0 -37L9 -14C20 -34 46 -24 42 5C37 -6 30 -7 27 5V24Z"/>' +
    '<rect x="-29" y="29" width="58" height="9" rx="4"/><circle cx="-42" cy="11" r="7"/><circle cy="-41" r="7"/><circle cx="42" cy="11" r="7"/>', 'art');

  function cardName(card) {
    if (card.k) return card.k === 'fool' ? 'Fool' : 'Sorcerer';
    return Rules.SUITS[card.s] + ' ' + card.v;
  }

  function cardFace(card, tag, props) {
    const kind = card.k || SUIT_CLASS[card.s];
    const el = h(tag || 'div', { ...props, class: 'card ' + kind + ' ' + ((props && props.class) || ''), 'aria-label': cardName(card) });
    if (card.k) {
      el.append(card.k === 'fool' ? foolArt() : sorcererArt(), h('span', { class: 'label' }, cardName(card)));
    } else {
      el.append(h('span', { class: 'value' }, String(card.v)), emblem(card.s), h('span', { class: 'label' }, Rules.SUITS[card.s]));
    }
    return el;
  }

  // ---------- Home ----------

  function home(errorText) {
    view = null;
    const linked = (location.hash.match(/^#([A-Za-z]{5})$/) || [])[1];
    const nameBox = h('input', { id: 'name', maxlength: 14, autocomplete: 'off', value: remember.get() });
    const codeBox = h('input', { id: 'code', maxlength: 5, autocomplete: 'off', spellcheck: 'false', value: linked ? linked.toUpperCase() : '' });
    const problem = h('p', { class: 'problem', role: 'alert' }, errorText || '');

    const readName = () => {
      const name = nameBox.value.trim();
      if (!name) { problem.textContent = 'Type a name first.'; nameBox.focus(); return null; }
      remember.set(name);
      return name;
    };
    const joinIt = event => {
      event.preventDefault();
      const name = readName();
      if (!name) return;
      const code = codeBox.value.trim().toUpperCase();
      if (!/^[A-Z]{5}$/.test(code)) { problem.textContent = 'Room codes are 5 letters.'; codeBox.focus(); return; }
      enter(events => Network.joinRoom({ name, code, events }));
    };
    const host = solo => () => {
      const name = readName();
      if (name) enter(events => Network.hostRoom({ name, solo, events }));
    };

    show(h('section', { class: 'home' },
      h('div', { class: 'emblems' }, [0, 1, 2, 3].map(s => h('span', { class: SUIT_CLASS[s] }, emblem(s)))),
      h('h1', {}, 'Duskwing'),
      h('p', { class: 'lead' }, 'Foretell how many tricks you’ll take. Then take exactly that many.'),
      h('form', { onsubmit: joinIt },
        h('label', { for: 'name' }, 'Your name'), nameBox,
        h('label', { for: 'code' }, 'Room code'),
        h('div', { class: 'row' }, codeBox, h('button', { class: linked ? 'main' : '' }, 'Join room')),
        problem,
        h('div', { class: 'row' },
          h('button', { type: 'button', class: linked ? '' : 'main', onclick: host(false) }, 'Make a room'),
          h('button', { type: 'button', onclick: host(true) }, 'Practice with bots'))),
      h('button', { class: 'link', onclick: () => rulesDialog.showModal() }, 'How to play')));
  }

  function enter(open) {
    const events = {
      onReady() {},
      onView(next) {
        view = next;
        if (view.code) history.replaceState(null, '', '#' + view.code);
        render();
      },
      onStatus(text) {
        statusBar.textContent = text;
        if (!view && text) {
          show(h('section', { class: 'home' }, h('h1', {}, 'Duskwing'), h('p', { class: 'lead' }, text),
            h('button', { onclick: () => leave() }, 'Cancel')));
        }
      },
      onFatal(text) { leave(text); }
    };
    if (room) room.close();
    room = open(events);
    if (view && view.solo) room.start();
  }

  function leave(message) {
    if (room) room.close();
    room = null;
    statusBar.textContent = '';
    if (scoresDialog.open) scoresDialog.close();
    if (!message) history.replaceState(null, '', location.pathname + location.search);
    home(typeof message === 'string' ? message : '');
  }

  // Closing the host's tab ends the game for everyone, so ask first
  window.addEventListener('beforeunload', event => {
    if (view && view.isHost && !view.solo && view.members.length > 1) event.preventDefault();
  });

  // ---------- Lobby ----------

  function lobby() {
    const { members, isHost, peak, code } = view;
    const copy = async event => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(location.href);
        button.textContent = 'Link copied';
      } catch (e) {
        button.textContent = 'Copy the address bar';
      }
    };
    const enough = members.length >= Rules.MIN_PLAYERS;

    show(h('section', { class: 'lobby' },
      code && h('div', { class: 'invite' },
        h('p', {}, 'Room code'),
        h('p', { class: 'code' }, code),
        h('button', { 'data-key': 'copy', onclick: copy }, 'Copy invite link')),
      h('h2', {}, plural(members.length, 'player') + ' of ' + Rules.MAX_PLAYERS),
      h('ul', { class: 'members' }, members.map((m, i) => h('li', {},
        h('span', {}, m.name, i === view.seat && h('small', {}, ' you'), i === 0 && h('small', {}, ' host'), m.bot && h('small', {}, ' bot')),
        isHost && i > 0 && h('button', { class: 'link', 'aria-label': 'Remove ' + m.name, onclick: () => room.remove(i) }, 'Remove')))),
      isHost
        ? h('div', { class: 'setup' },
          h('button', { 'data-key': 'bot', disabled: members.length >= Rules.MAX_PLAYERS, onclick: () => room.addBot() }, 'Add a bot'),
          h('fieldset', {}, h('legend', {}, 'Game length'),
            [[5, 'Short'], [10, 'Medium'], [20, 'Full game']].map(([value, label]) => h('label', {},
              h('input', { type: 'radio', name: 'peak', 'data-key': 'peak' + value, checked: peak === value, onchange: () => room.setPeak(value) }),
              label + ' ', h('small', {}, plural(Rules.handSizes(value, Math.max(2, members.length)).length, 'round'))))),
          h('button', { class: 'main', 'data-key': 'start', disabled: !enough, onclick: () => room.start() },
            enough ? 'Start game' : 'Waiting for one more player'))
        : h('p', { class: 'lead' }, 'Waiting for the host to start.'),
      h('p', { class: 'footer-links' },
        h('button', { class: 'link', onclick: () => rulesDialog.showModal() }, 'How to play'),
        h('button', { class: 'link', onclick: () => leave() }, 'Leave'))));
  }

  // ---------- Table ----------

  function headline(g) {
    const me = view.seat;
    const nameOf = seat => (seat === me ? 'You' : g.players[seat].name);
    if (g.phase === 'trump') {
      return g.turn === me ? 'You turned up a Sorcerer. Choose the trump suit.'
        : g.players[g.turn].name + ' turned up a Sorcerer and is choosing trump.';
    }
    if (g.phase === 'bid') {
      return g.turn === me ? 'How many tricks will you take?' : g.players[g.turn].name + ' is bidding.';
    }
    if (g.phase === 'trickEnd') {
      const winner = g.trick[Rules.resolveTrick(g.trick, g.trump).winner].seat;
      return nameOf(winner) + (winner === me ? ' take the trick.' : ' takes the trick.');
    }
    if (g.phase === 'play') {
      if (g.turn !== me) return g.players[g.turn].name + ' is choosing a card.';
      const { led } = Rules.resolveTrick(g.trick, g.trump);
      if (led === null) return g.trick.length ? 'Your turn. Play anything.' : 'Your turn. Lead any card.';
      return g.hand.some(c => c.s === led)
        ? 'Your turn. Follow ' + Rules.SUITS[led] + ', or play a Sorcerer or Fool.'
        : 'Your turn. No ' + Rules.SUITS[led] + ' in hand, so play anything.';
    }
    return '';
  }

  function seatPanel(g, i) {
    const p = g.players[i];
    const member = view.members[i];
    const called = g.bids[i];
    const active = ['trump', 'bid', 'play'].includes(g.phase) && g.turn === i;
    const bidding = g.phase === 'trump' || g.phase === 'bid';
    const progress = !bidding ? g.taken[i] + ' of ' + called
      : called !== null ? 'Bid ' + called : active ? (g.phase === 'bid' ? 'Bidding' : 'Choosing') : 'Waiting';
    const hit = !bidding && g.taken[i] === called;
    return h('li', { class: 'seat' + (active ? ' active' : '') + (i === view.seat ? ' me' : '') },
      h('span', { class: 'who' }, p.name, g.dealer === i && h('small', {}, ' dealer'), member.away && h('small', {}, ' away')),
      h('span', { class: 'progress' + (hit ? ' hit' : '') }, progress),
      h('span', { class: 'points' }, plural(p.score, 'pt').replace('-', '\u2212')));
  }

  function table() {
    const g = view.game;
    const size = g.sizes[g.round];
    const trick = Rules.resolveTrick(g.trick, g.trump);
    const trickKey = g.round + ':' + g.trick.map(t => t.card.id).join();
    const isNew = trickKey !== lastTrickKey && g.trick.length > 0;
    lastTrickKey = trickKey;

    const played = g.trick.map((t, i) => {
      const winning = i === trick.winner;
      return h('figure', { class: (winning ? 'winning' : '') + (isNew && i === g.trick.length - 1 ? ' fresh' : '') },
        cardFace(t.card),
        h('figcaption', {}, t.seat === view.seat ? 'You' : g.players[t.seat].name,
          winning && h('small', {}, g.phase === 'trickEnd' ? 'takes it' : 'winning')));
    });

    const mine = g.turn === view.seat;
    const choosing = g.phase === 'trump' && mine;
    const calling = g.phase === 'bid' && mine;
    let middle;
    if (choosing) {
      middle = h('div', { class: 'suits' }, Rules.SUITS.map((name, s) =>
        h('button', { class: SUIT_CLASS[s], 'data-key': 'suit' + s, onclick: () => room.act({ type: 'trump', suit: s }) }, emblem(s), name)));
    } else if (calling) {
      middle = h('div', { class: 'calls' + (size > 8 ? ' many' : '') }, Array.from({ length: size + 1 }, (_, n) =>
        h('button', { 'data-key': 'call' + n, onclick: () => room.act({ type: 'bid', amount: n }) }, String(n))));
    } else {
      middle = h('div', { class: 'trick' }, played);
    }
    const totalBid = g.bids.reduce((sum, b) => sum + (b || 0), 0);

    const myTurn = g.phase === 'play' && g.turn === view.seat;
    show(h('section', { class: 'table' },
      h('header', {},
        h('p', {}, h('strong', {}, 'Round ' + (g.round + 1) + ' of ' + g.sizes.length), h('small', {}, plural(size, 'card') + ' each')),
        h('p', { class: 'trump' }, h('small', {}, 'Trump'),
          g.trump !== null ? h('strong', { class: 'chip ' + SUIT_CLASS[g.trump] }, emblem(g.trump), Rules.SUITS[g.trump])
            : h('strong', {}, g.phase === 'trump' ? 'Being chosen' : g.trumpCard ? 'None (a Fool turned up)' : 'None this round')),
        h('p', {}, h('small', {}, 'Total bid'), h('strong', {}, totalBid + ' for ' + plural(size, 'trick'))),
        h('p', { class: 'tools' },
          h('button', { class: 'link', 'data-key': 'scores', onclick: () => openScores() }, 'Scores'),
          h('button', { class: 'link', 'data-key': 'rules', onclick: () => rulesDialog.showModal() }, 'Rules'),
          h('button', { class: 'link', 'data-key': 'leave', onclick: () => { if (view.solo || view.game.phase === 'over' || leave.asked) { leave.asked = false; leave(); } else { leave.asked = true; statusBar.textContent = view.isHost ? 'You are the host, so leaving ends the game. Press Leave again to go.' : 'Press Leave again to go. A bot will take your seat.'; setTimeout(() => { leave.asked = false; statusBar.textContent = ''; }, 5000); } } }, 'Leave'))),
      h('ul', { class: 'seats' }, g.players.map((_, i) => seatPanel(g, i))),
      h('div', { class: 'middle' },
        h('p', { class: 'headline' + (myTurn || calling || choosing ? ' mine' : ''), role: 'status' }, headline(g)),
        middle),
      h('div', { class: 'hand' + (g.hand.length > 8 ? ' many' : ''), 'aria-label': 'Your hand' }, g.hand.map(card => cardFace(card, 'button', {
        'data-key': card.id,
        class: myTurn && !g.legal.includes(card.id) ? 'blocked' : '',
        disabled: !g.legal.includes(card.id),
        onclick: () => room.act({ type: 'play', card: card.id })
      })))));
  }

  // ---------- Scores ----------

  function scoreTable(g) {
    return h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Cards'), g.players.map(p => h('th', { scope: 'col' }, p.name)))),
      h('tbody', {}, g.history.map(r => h('tr', {}, h('th', { scope: 'row' }, String(r.size)),
        r.change.map((c, i) => h('td', { class: c > 0 ? 'good' : '' }, signed(c), h('small', {}, r.taken[i] + ' of ' + r.bids[i])))))),
      h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Total'), g.players.map(p => h('td', {}, String(p.score).replace('-', '\u2212')))))));
  }

  function openScores() {
    const g = view.game;
    scoresDialog.replaceChildren(h('h2', {}, 'Scores'),
      g.history.length ? scoreTable(g) : h('p', {}, 'No rounds finished yet.'),
      h('button', { onclick: () => scoresDialog.close() }, 'Close'));
    scoresDialog.showModal();
  }

  function results() {
    const g = view.game;
    const over = g.phase === 'over';
    let title;
    if (over) {
      const best = Math.max(...g.players.map(p => p.score));
      const winners = g.players.filter(p => p.score === best).map(p => p.name);
      title = winners.length > 1 ? winners.join(' and ') + ' tie for first' : winners[0] + ' wins';
    } else {
      const r = g.history[g.history.length - 1];
      const hit = r.change[view.seat] > 0;
      title = (hit ? 'Bid made: ' : 'Bid missed: ') + signed(r.change[view.seat]);
    }
    let action;
    if (!view.isHost) action = h('p', { class: 'lead' }, over ? 'The host can start another game.' : 'Next round starts soon.');
    else if (over) action = h('button', { class: 'main', onclick: () => room.backToLobby() }, 'Play again');
    else action = h('button', { class: 'main', onclick: () => room.nextRound() }, 'Next round');
    show(h('section', { class: 'results' }, h('h1', {}, title), scoreTable(g), action,
      over && h('button', { class: 'link', onclick: () => leave() }, 'Leave')));
  }

  function render() {
    if (!view.game) return lobby();
    if (scoresDialog.open && view.game.phase !== 'play') scoresDialog.close();
    if (view.game.phase === 'roundEnd' || view.game.phase === 'over') return results();
    return table();
  }

  document.getElementById('close-rules').addEventListener('click', () => rulesDialog.close());
  home();
})();
