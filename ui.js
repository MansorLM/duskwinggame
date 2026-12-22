/* Duskwing screens. Draws whatever view the room sends and passes clicks back. */
(function () {
  'use strict';

  const app = document.getElementById('app');
  const statusBar = document.getElementById('status');
  const rulesDialog = document.getElementById('rules');
  const scoresDialog = document.getElementById('scores');
  const SUIT_CLASS = ['ember', 'fern', 'tide', 'rose'];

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

  const WINGS = [
    ['M3 -8C18 -40 46 -40 48 -30C46 -8 26 2 4 4Z', 'M4 5C22 4 36 16 28 35C16 34 6 20 3 11Z'],
    ['M3 -6C8 -38 42 -42 45 -20C48 3 24 8 4 4Z', 'M4 5C32 5 38 24 22 31C10 33 4 18 3 11Z'],
    ['M3 -8C14 -30 40 -35 48 -24C38 -16 34 0 4 4Z', 'M4 5C20 2 29 13 22 24C18 32 27 40 24 46C13 44 9 28 3 12Z'],
    ['M3 -6C6 -34 24 -42 33 -36L46 -15L35 -9L38 4L4 5Z', 'M4 6L33 9L27 18L30 28L16 32C8 28 4 20 3 11Z']
  ];
  const SPOTS = [[30, -24, 4], [27, -17, 7], [31, -21, 3], [25, -20, 5]];

  function svg(inner, cls) {
    const holder = document.createElement('template');
    holder.innerHTML = '<svg class="' + cls + '" viewBox="-50 -50 100 100" aria-hidden="true">' + inner + '</svg>';
    return holder.content.firstChild;
  }

  function moth(suit) {
    const [x, y, r] = SPOTS[suit];
    const half = WINGS[suit].map(d => '<path d="' + d + '"/>').join('') +
      '<circle class="spot" cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
    return svg('<g>' + half + '</g><g transform="scale(-1 1)">' + half + '</g>' +
      '<ellipse rx="3.4" ry="15" cy="2"/>' +
      '<path class="feeler" d="M1 -12Q5 -26 13 -31M-1 -12Q-5 -26 -13 -31"/>', 'art');
  }

  const eclipseArt = () => svg('<circle r="31" class="sun"/><circle r="27" cx="7" cy="-5" class="shade"/>', 'art');
  const echoArt = () => svg('<circle r="7"/><circle r="18" class="ring"/><circle r="29" class="ring"/><circle r="40" class="ring"/>', 'art');

  function cardName(card) {
    if (card.k) return card.k === 'echo' ? 'Echo' : 'Eclipse';
    return Rules.SUITS[card.s] + ' ' + card.v;
  }

  function cardFace(card, tag, props) {
    const kind = card.k || SUIT_CLASS[card.s];
    const el = h(tag || 'div', { ...props, class: 'card ' + kind + ' ' + ((props && props.class) || ''), 'aria-label': cardName(card) });
    if (card.k) {
      el.append(card.k === 'echo' ? echoArt() : eclipseArt(), h('span', { class: 'label' }, cardName(card)));
    } else {
      el.append(h('span', { class: 'value' }, String(card.v)), moth(card.s), h('span', { class: 'label' }, Rules.SUITS[card.s]));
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
      h('div', { class: 'swarm' }, [0, 1, 2, 3].map(s => h('span', { class: SUIT_CLASS[s] }, moth(s)))),
      h('h1', {}, 'Duskwing'),
      h('p', { class: 'lead' }, 'Say how many tricks you’ll take. Then take exactly that many.'),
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
            [[4, 'Short'], [6, 'Medium'], [8, 'Long']].map(([value, label]) => h('label', {},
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
    if (g.phase === 'bid') {
      if (g.bids[me] === null) return 'How many tricks will you take?';
      const left = g.hasBid.filter(done => !done).length;
      return 'You called ' + g.bids[me] + '. Waiting for ' + plural(left, 'player') + '.';
    }
    if (g.phase === 'trickEnd') {
      const winner = g.trick[Rules.resolveTrick(g.trick, g.moon).winner].seat;
      return nameOf(winner) + (winner === me ? ' take the trick.' : ' takes the trick.');
    }
    if (g.phase === 'play') {
      if (g.turn !== me) return g.players[g.turn].name + ' is choosing a card.';
      const { led } = Rules.resolveTrick(g.trick, g.moon);
      if (led === null) return g.trick.length ? 'Your turn. Play anything.' : 'Your turn. Lead any card.';
      return g.hand.some(c => c.s === led)
        ? 'Your turn. Follow ' + Rules.SUITS[led] + ' or play a special.'
        : 'Your turn. No ' + Rules.SUITS[led] + ' in hand, so play anything.';
    }
    return '';
  }

  function seatPanel(g, i) {
    const p = g.players[i];
    const member = view.members[i];
    const called = g.bids[i];
    const active = g.phase === 'play' ? g.turn === i : g.phase === 'bid' && !g.hasBid[i];
    let progress;
    if (g.phase === 'bid') progress = g.hasBid[i] ? 'Called' : 'Thinking';
    else progress = g.taken[i] + ' of ' + called;
    const hit = g.phase !== 'bid' && g.taken[i] === called;
    return h('li', { class: 'seat' + (active ? ' active' : '') + (i === view.seat ? ' me' : '') },
      h('span', { class: 'who' }, p.name, member.away && h('small', {}, ' away')),
      h('span', { class: 'progress' + (hit ? ' hit' : '') }, progress),
      h('span', { class: 'points' }, plural(p.score, 'pt').replace('-', '\u2212')));
  }

  function table() {
    const g = view.game;
    const size = g.sizes[g.round];
    const trick = Rules.resolveTrick(g.trick, g.moon);
    const trickKey = g.round + ':' + g.trick.map(t => t.card.id).join();
    const isNew = trickKey !== lastTrickKey && g.trick.length > 0;
    lastTrickKey = trickKey;

    const played = g.trick.map((t, i) => {
      const winning = i === trick.winner;
      const copied = t.card.k === 'echo' && trick.as[i];
      return h('figure', { class: (winning ? 'winning' : '') + (isNew && i === g.trick.length - 1 ? ' fresh' : '') },
        cardFace(t.card),
        h('figcaption', {}, t.seat === view.seat ? 'You' : g.players[t.seat].name,
          t.card.k === 'echo' && h('small', {}, copied ? 'copies ' + Rules.SUITS[copied.s] + ' ' + copied.v : 'nothing to copy'),
          winning && h('small', {}, g.phase === 'trickEnd' ? 'takes it' : 'winning')));
    });

    const calling = g.phase === 'bid' && g.bids[view.seat] === null;
    const middle = calling
      ? h('div', { class: 'calls' }, Array.from({ length: size + 1 }, (_, n) =>
        h('button', { 'data-key': 'call' + n, onclick: () => room.act({ type: 'bid', amount: n }) }, String(n))))
      : h('div', { class: 'trick' }, played);

    const myTurn = g.phase === 'play' && g.turn === view.seat;
    show(h('section', { class: 'table' },
      h('header', {},
        h('p', {}, h('strong', {}, 'Round ' + (g.round + 1) + ' of ' + g.sizes.length), h('small', {}, plural(size, 'card') + ' each')),
        h('p', { class: 'moon' }, h('small', {}, 'Moon suit'),
          g.moon === null ? h('strong', {}, 'None') : h('strong', { class: SUIT_CLASS[g.moon] }, moth(g.moon), Rules.SUITS[g.moon])),
        h('p', { class: 'tools' },
          h('button', { class: 'link', 'data-key': 'scores', onclick: () => openScores() }, 'Scores'),
          h('button', { class: 'link', 'data-key': 'rules', onclick: () => rulesDialog.showModal() }, 'Rules'),
          h('button', { class: 'link', 'data-key': 'leave', onclick: () => { if (view.solo || view.game.phase === 'over' || leave.asked) { leave.asked = false; leave(); } else { leave.asked = true; statusBar.textContent = view.isHost ? 'You are the host, so leaving ends the game. Press Leave again to go.' : 'Press Leave again to go. A bot will take your seat.'; setTimeout(() => { leave.asked = false; statusBar.textContent = ''; }, 5000); } } }, 'Leave'))),
      h('ul', { class: 'seats' }, g.players.map((_, i) => seatPanel(g, i))),
      h('div', { class: 'middle' + (trick.flipped ? ' flipped' : '') },
        h('p', { class: 'headline' + (myTurn || calling ? ' mine' : ''), role: 'status' }, headline(g)),
        trick.flipped && h('p', { class: 'flip-note' }, 'Eclipse: the lowest card wins this trick.'),
        middle),
      h('div', { class: 'hand', 'aria-label': 'Your hand' }, g.hand.map(card => cardFace(card, 'button', {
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
      title = (hit ? 'On target: ' : 'Missed: ') + signed(r.change[view.seat]);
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
