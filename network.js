/*
 * Duskwing rooms.
 *
 * The player who makes the room is the host. Their browser runs the real game and
 * sends each player only what that player may see. Guests send requests ("call 2",
 * "play card 0-7") and the host checks them against the rules.
 *
 * PeerJS introduces the browsers to each other; after that they talk directly (WebRTC).
 */
(function () {
  'use strict';

  const PREFIX = 'duskwing-v2-';
  const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words
  const PEER_OPTIONS = window.DUSKWING_PEER_OPTIONS || {}; // see README: own server
  const TURN_LIMIT = 60000;   // an online player gets this long before a bot moves for them
  const SILENCE_LIMIT = 20000; // no message for this long counts as disconnected
  const BOT_NAMES = ['Bramble', 'Orrin', 'Sable', 'Thistle', 'Quill', 'Wren'];

  const makeCode = () => Array.from({ length: 5 },
    () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
  const cleanName = name => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Player';

  // ---------- Host ----------

  /* events: onView(view), onStatus(text), onFatal(text), onReady() */
  function hostRoom({ name, solo, events }) {
    let peer = null;
    let game = null;
    let timer = null;
    let closed = false;
    let peak = 20; // most rounds to play; the deck may allow fewer
    let code = null;
    // The host is always seat 0
    let members = [{ name: cleanName(name), token: null, conn: null, bot: false, away: false }];

    function uniqueName(wanted) {
      const base = cleanName(wanted);
      let result = base;
      for (let n = 2; members.some(m => m.name === result); n++) result = base.slice(0, 11) + ' ' + n;
      return result;
    }

    function viewForSeat(seat) {
      return {
        type: 'view',
        code,
        solo: !!solo,
        seat,
        isHost: seat === 0,
        peak,
        members: members.map(m => ({ name: m.name, bot: m.bot, away: m.away })),
        game: game ? Rules.viewFor(game, seat) : null
      };
    }

    function update() {
      if (closed) return;
      members.forEach((m, seat) => {
        if (m.conn && m.conn.open) m.conn.send(viewForSeat(seat));
      });
      events.onView(viewForSeat(0));
      schedule();
    }

    // Decide what should happen next without anyone clicking
    function schedule() {
      clearTimeout(timer);
      if (!game) return;
      const later = (ms, action) => { timer = setTimeout(() => { action(); update(); }, ms); };
      const automatic = seat => members[seat].bot || members[seat].away;

      if (game.phase === 'trump' || game.phase === 'bid' || game.phase === 'play') {
        const seat = game.turn;
        const move = () => {
          if (game.phase === 'trump') Rules.chooseTrump(game, seat, Rules.botTrump(game, seat));
          else if (game.phase === 'bid') Rules.bid(game, seat, Rules.botBid(game, seat));
          else Rules.play(game, seat, Rules.botPlay(game, seat));
        };
        if (automatic(seat)) later(game.phase === 'play' ? 900 : 700, move);
        else if (!solo) later(TURN_LIMIT, move);
      } else if (game.phase === 'trickEnd') {
        later(2200, () => Rules.finishTrick(game));
      } else if (game.phase === 'roundEnd' && !solo) {
        later(15000, () => Rules.nextRound(game));
      }
    }

    // Every move, from the host or a guest, comes through here
    function act(seat, message) {
      if (!game || !message) return;
      let changed = false;
      if (message.type === 'trump') changed = Rules.chooseTrump(game, seat, message.suit);
      if (message.type === 'bid') changed = Rules.bid(game, seat, message.amount);
      if (message.type === 'play') changed = Rules.play(game, seat, message.card);
      if (changed) update();
    }

    function join(conn, message) {
      const refuse = text => {
        conn.send({ type: 'refused', text });
        setTimeout(() => conn.close(), 500);
      };
      const token = String(message.token || '').slice(0, 60);
      const returning = members.find(m => m.token && m.token === token);
      if (returning) {
        const old = returning.conn;
        returning.conn = conn;
        returning.away = false;
        if (old && old !== conn && old.open) {
          old.send({ type: 'refused', text: 'This seat was opened in another tab.' });
          setTimeout(() => old.close(), 500);
        }
      } else {
        if (game) return refuse('That game has already started. Ask the host to let you in next game.');
        if (members.length >= Rules.MAX_PLAYERS) return refuse('That room is full.');
        members.push({ name: uniqueName(message.name), token, conn, bot: false, away: false });
      }
      update();
    }

    function leave(conn) {
      const member = members.find(m => m.conn === conn);
      if (!member) return;
      member.conn = null;
      if (game) member.away = true; // a bot covers the seat until they return
      else members = members.filter(m => m !== member);
      update();
    }

    function open() {
      code = makeCode();
      peer = new Peer(PREFIX + code, PEER_OPTIONS);
      peer.on('open', () => { events.onStatus(''); events.onReady(); update(); });
      peer.on('connection', conn => {
        conn.lastHeard = Date.now();
        conn.on('data', message => {
          conn.lastHeard = Date.now();
          if (!message || typeof message !== 'object') return;
          if (message.type === 'join') return join(conn, message);
          if (message.type === 'ping') return conn.send({ type: 'pong' });
          const seat = members.findIndex(m => m.conn === conn);
          if (seat > 0) act(seat, message);
        });
        conn.on('close', () => leave(conn));
        conn.on('error', () => leave(conn));
      });
      peer.on('disconnected', () => {
        // Current players stay connected; this only affects new arrivals
        setTimeout(() => { if (!closed && !peer.destroyed) peer.reconnect(); }, 3000);
      });
      peer.on('error', error => {
        if (error.type === 'unavailable-id') { peer.destroy(); return open(); }
        if (error.type === 'browser-incompatible') return events.onFatal('This browser does not support online rooms.');
        if (members.length > 1 || game) return;
        events.onFatal('Could not reach the room service. Check your connection; some school networks block it.');
      });
    }

    const watchdog = setInterval(() => {
      members.forEach(m => {
        if (m.conn && Date.now() - m.conn.lastHeard > SILENCE_LIMIT) {
          const conn = m.conn;
          leave(conn);
          conn.close();
        }
      });
    }, 5000);

    const room = {
      act: message => act(0, message),
      addBot() {
        if (game || members.length >= Rules.MAX_PLAYERS) return;
        const free = BOT_NAMES.find(b => !members.some(m => m.name === b)) || 'Bot';
        members.push({ name: uniqueName(free), token: null, conn: null, bot: true, away: false });
        update();
      },
      remove(seat) {
        if (game || seat < 1 || !members[seat]) return;
        const [gone] = members.splice(seat, 1);
        if (gone.conn) {
          const conn = gone.conn;
          conn.send({ type: 'refused', text: 'The host removed you from the room.' });
          setTimeout(() => conn.close(), 500);
        }
        update();
      },
      setPeak(value) { if (!game) { peak = value; update(); } },
      start() {
        if (game || members.length < Rules.MIN_PLAYERS) return;
        game = Rules.createGame(members, peak);
        update();
      },
      nextRound() { if (game) { Rules.nextRound(game); update(); } },
      backToLobby() {
        clearTimeout(timer);
        game = null;
        members = members.filter(m => !m.away);
        update();
      },
      close() {
        closed = true;
        clearTimeout(timer);
        clearInterval(watchdog);
        members.forEach(m => { if (m.conn) m.conn.close(); });
        if (peer) peer.destroy();
      }
    };

    if (solo) {
      room.addBot(); room.addBot(); room.addBot();
      events.onReady();
    } else {
      events.onStatus('Opening a room…');
      open();
    }
    return room;
  }

  // ---------- Guest ----------

  function joinRoom({ name, code, events }) {
    const token = seatToken();
    let peer = null;
    let conn = null;
    let closed = false;
    let everJoined = false;
    let attempts = 0;
    let lastHeard = Date.now();
    let retryTimer = null;

    function seatToken() {
      // Kept per tab, so a refresh gets the same seat back
      try {
        let saved = sessionStorage.getItem('duskwing-token');
        if (!saved) {
          saved = Math.random().toString(36).slice(2) + Date.now().toString(36);
          sessionStorage.setItem('duskwing-token', saved);
        }
        return saved;
      } catch (e) {
        return Math.random().toString(36).slice(2);
      }
    }

    function fail(text) {
      room.close();
      events.onFatal(text);
    }

    function retry(reason) {
      if (closed || retryTimer) return;
      attempts++;
      if (attempts > (everJoined ? 12 : 3)) {
        return fail(everJoined ? 'Lost the connection to the host.' : reason);
      }
      events.onStatus(everJoined ? 'Connection lost. Reconnecting…' : 'Still trying to connect…');
      retryTimer = setTimeout(() => { retryTimer = null; connect(); }, 2500);
    }

    function connect() {
      if (peer) peer.destroy();
      lastHeard = Date.now();
      const thisPeer = peer = new Peer(PEER_OPTIONS);
      const current = () => !closed && peer === thisPeer;
      thisPeer.on('open', () => {
        if (!current()) return;
        conn = thisPeer.connect(PREFIX + code, { reliable: true });
        conn.on('open', () => conn.send({ type: 'join', name, token }));
        conn.on('data', message => {
          if (!current() || !message) return;
          lastHeard = Date.now();
          if (message.type === 'refused') return fail(message.text);
          if (message.type === 'view') {
            attempts = 0;
            events.onStatus('');
            if (!everJoined) { everJoined = true; events.onReady(); }
            events.onView(message);
          }
        });
        conn.on('close', () => { if (current()) retry('The room closed.'); });
      });
      thisPeer.on('error', error => {
        if (!current()) return;
        if (error.type === 'peer-unavailable') {
          if (!everJoined) return fail('No room with the code ' + code + '. Check it with the host.');
          return retry();
        }
        retry('Could not reach the room. Some school networks block direct connections; try another network.');
      });
    }

    const heartbeat = setInterval(() => {
      if (conn && conn.open) conn.send({ type: 'ping' });
      if (Date.now() - lastHeard > SILENCE_LIMIT) {
        retry('Could not connect to the host. Some school networks block direct connections; try another network.');
      }
    }, 5000);

    const room = {
      act(message) { if (conn && conn.open) conn.send(message); },
      close() {
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(retryTimer);
        if (peer) peer.destroy();
      }
    };
    events.onStatus('Joining room ' + code + '…');
    connect();
    return room;
  }

  window.Network = { hostRoom, joinRoom };
})();
