/*
 * Duskwing rooms.
 *
 * The player who makes the room is the host. Their browser runs the real game and
 * sends each player only what that player may see. Guests send requests ("call 2",
 * "play card 0-7") and the host checks them against the rules.
 *
 * Messages travel through a Firebase Realtime Database, over ordinary secure web traffic:
 *   rooms/CODE/host           the host's id (the room is open while this exists)
 *   rooms/CODE/players/ID     written by a guest to take a seat; removed when they leave
 *   rooms/CODE/moves/ID/...   a guest's requests; the host deletes each one after reading it
 *   rooms/CODE/views/ID       what that guest may see, written by the host
 * Firebase deletes the room when the host's tab closes.
 */
(function () {
  'use strict';

  const PREFIX = 'duskwing-v2-';
  const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words
  const TURN_LIMIT = 60000;   // an online player gets this long before a bot moves for them
  const START_LIMIT = 15000;  // give up if Firebase has not answered by then
  const HOST_WAIT = 45000;    // how long guests wait for a host who dropped out
  const BOT_NAMES = ['Bramble', 'Orrin', 'Sable', 'Thistle', 'Quill', 'Wren'];

  const makeCode = () => Array.from({ length: 5 },
    () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
  const cleanName = name => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Player';

  // ---------- Firebase ----------

  const problem = code => Object.assign(new Error(code), { code });

  function withLimit(promise) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(problem('timeout')), START_LIMIT); });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
  }

  let openRooms = 0; // online rooms in this tab, so the last one out can hang up

  // Sign in without an account. The id lasts as long as the tab, so a refresh keeps the same seat.
  async function signIn() {
    if (!firebase.apps.length) {
      const config = window.DUSKWING_FIREBASE;
      if (!config || !config.apiKey || config.apiKey.startsWith('PASTE')) throw problem('no-config');
      if (!config.databaseURL) throw problem('no-database-url');
      firebase.initializeApp(config);
    }
    const auth = firebase.auth();
    await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
    const { user } = await auth.signInAnonymously();
    const db = firebase.database();
    db.goOnline();
    return { db, uid: user.uid };
  }

  // The free plan counts open connections, so do not hold one on the home screen
  function hangUp() {
    openRooms--;
    if (openRooms > 0 || !firebase.apps.length) return;
    try { firebase.database().goOffline(); } catch (e) { /* bad settings, so it never connected */ }
  }

  function explain(error) {
    const code = String((error && error.code) || '');
    console.error('Duskwing:', error);
    if (code === 'no-config') return 'Online rooms are not set up yet. Add your Firebase settings to firebase-config.js.';
    if (code === 'no-database-url') return 'firebase-config.js is missing its databaseURL.';
    if (/operation-not-allowed|configuration-not-found|admin-restricted/.test(code)) return 'Turn on Anonymous sign-in in the Firebase console.';
    if (/too-many-requests|quota/.test(code)) return 'Too many new players from this network at once. Try again later, or raise the sign-up quota in Firebase.';
    if (/api-key/.test(code)) return 'Firebase did not accept the apiKey in firebase-config.js.';
    if (/permission.denied/i.test(code)) return 'Firebase refused the room. Check that the database rules are published.';
    return 'Could not reach the room service. Check your connection, or ask whether this network blocks Firebase.';
  }

  const parse = text => { try { return JSON.parse(text); } catch (e) { return null; } };

  // ---------- Host ----------

  /* events: onView(view), onStatus(text), onFatal(text), onReady() */
  function hostRoom({ name, solo, events }) {
    let db = null;
    let roomRef = null;
    let uid = null;
    let stopListening = [];
    let game = null;
    let timer = null;
    let closed = false;
    let peak = 20; // most rounds to play; the deck may allow fewer
    let code = null;
    // The host is always seat 0
    let members = [{ name: cleanName(name), uid: null, bot: false, away: false }];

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

    // "visit" says which visit to the room this answers, so nobody acts on an old message
    function send(member, message) {
      roomRef.child('views/' + member.uid).set(JSON.stringify({ ...message, visit: member.visit })).catch(() => {});
    }

    function update() {
      if (closed) return;
      members.forEach((m, seat) => {
        if (m.uid && !m.away) send(m, viewForSeat(seat));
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

    function join(id, visitor) {
      if (!visitor || typeof visitor !== 'object') return;
      const visit = String(visitor.visit || '');
      const refuse = text => send({ uid: id, visit }, { type: 'refused', text });
      const returning = members.find(m => m.uid === id);
      if (returning) {
        returning.visit = visit;
        returning.away = false;
      } else {
        if (game) return refuse('That game has already started. Ask the host to let you in next game.');
        if (members.length >= Rules.MAX_PLAYERS) return refuse('That room is full.');
        members.push({ name: uniqueName(visitor.name), uid: id, visit, bot: false, away: false });
      }
      update();
    }

    function leave(id) {
      const member = members.find(m => m.uid === id);
      if (!member) return;
      if (game) member.away = true; // a bot covers the seat until they return
      else members = members.filter(m => m !== member);
      update();
    }

    function listen(ref, event, action) {
      ref.on(event, action, () => {}); // a refused read just means the room is gone; see watchRoom
      stopListening.push(() => ref.off(event, action));
    }

    function hearPlayers() {
      const players = roomRef.child('players');
      const moves = {};
      const arrive = snap => {
        const id = snap.key;
        if (!moves[id]) {
          moves[id] = true;
          listen(roomRef.child('moves/' + id), 'child_added', move => {
            move.ref.remove().catch(() => {});
            const seat = members.findIndex(m => m.uid === id);
            if (seat > 0) act(seat, parse(move.val()));
          });
        }
        join(id, parse(snap.val()));
      };
      listen(players, 'child_added', arrive);
      listen(players, 'child_changed', arrive);
      listen(players, 'child_removed', snap => {
        roomRef.child('views/' + snap.key).remove().catch(() => {});
        leave(snap.key);
      });
    }

    async function publish() {
      stopListening.forEach(stop => stop());
      stopListening = [];
      await roomRef.set({ host: uid, created: firebase.database.ServerValue.TIMESTAMP });
      if (closed) return;
      await roomRef.onDisconnect().remove();
      if (!closed) hearPlayers();
    }

    // If the host's connection drops, Firebase deletes the room. Put it back under the same code.
    function watchRoom() {
      let restoring = false;
      let connected = true;
      let here = true;
      const restore = async () => {
        if (closed || restoring || here || !connected) return;
        restoring = true;
        members.filter(m => m.uid).forEach(m => leave(m.uid)); // guests sit down again by themselves
        try { await publish(); } catch (e) { console.error('Duskwing:', e); }
        restoring = false;
        if (!here) setTimeout(restore, 1000);
      };
      const connection = db.ref('.info/connected');
      const host = roomRef.child('host');
      const onConnection = snap => {
        connected = snap.val() === true;
        events.onStatus(connected ? '' : 'Connection lost. Reconnecting…');
        if (connected) {
          roomRef.onDisconnect().remove().catch(() => {});
          restore();
        }
      };
      const onHost = snap => { here = snap.exists(); restore(); };
      connection.on('value', onConnection);
      host.on('value', onHost);
      return () => { connection.off('value', onConnection); host.off('value', onHost); };
    }

    let stopWatching = () => {};

    async function open() {
      ({ db, uid } = await signIn());
      for (let tries = 1; !closed; tries++) {
        code = makeCode();
        roomRef = db.ref('rooms/' + code);
        try {
          await publish();
          break;
        } catch (error) {
          if (tries === 4) throw error; // a taken code is refused too, so try a few
        }
      }
      if (closed) return;
      stopWatching = watchRoom();
      events.onStatus('');
      events.onReady();
      update();
    }

    const room = {
      act: message => act(0, message),
      addBot() {
        if (game || members.length >= Rules.MAX_PLAYERS) return;
        const free = BOT_NAMES.find(b => !members.some(m => m.name === b)) || 'Bot';
        members.push({ name: uniqueName(free), uid: null, bot: true, away: false });
        update();
      },
      remove(seat) {
        if (game || seat < 1 || !members[seat]) return;
        const [gone] = members.splice(seat, 1);
        if (gone.uid) send(gone, { type: 'refused', text: 'The host removed you from the room.' });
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
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        if (solo) return;
        stopWatching();
        stopListening.forEach(stop => stop());
        if (!roomRef) return hangUp();
        const guests = members.filter(m => m.uid && !m.away);
        guests.forEach(m => send(m, { type: 'refused', text: 'The host closed the room.' }));
        // Leave a moment for guests to read that before the room goes
        setTimeout(() => {
          withLimit(roomRef.remove()).catch(() => {}).then(hangUp);
        }, guests.length ? 1500 : 0);
      }
    };

    if (solo) {
      room.addBot(); room.addBot(); room.addBot();
      events.onReady();
    } else {
      openRooms++;
      events.onStatus('Opening a room…');
      withLimit(open()).catch(error => { if (!closed) events.onFatal(explain(error)); });
    }
    return room;
  }

  // ---------- Guest ----------

  function joinRoom({ name, code, events }) {
    const visit = Math.random().toString(36).slice(2);
    let closed = false;
    let everJoined = false;
    let replaced = false; // another tab took over this seat
    let roomRef = null;
    let me = null;
    let uid = null;
    let stopListening = [];
    let hostHere = false;
    let hostTimer = null;
    let sitTimer = null;

    function fail(text) {
      if (closed) return;
      room.close();
      events.onFatal(text);
    }

    function listen(ref, action) {
      const onValue = snap => { if (!closed) action(snap); };
      ref.on('value', onValue, error => fail(explain(error)));
      stopListening.push(() => ref.off('value', onValue));
    }

    // Take a seat. Also runs again whenever the seat disappears after a dropped connection.
    function sit(delay) {
      if (sitTimer) return;
      sitTimer = setTimeout(() => {
        sitTimer = null;
        if (closed || !hostHere) return;
        me.onDisconnect().remove().catch(() => {});
        me.set(JSON.stringify({ name: String(name).slice(0, 14), visit })).catch(() => {});
      }, delay);
    }

    async function open() {
      const signedIn = await signIn();
      if (closed) return;
      uid = signedIn.uid;
      roomRef = signedIn.db.ref('rooms/' + code);
      me = roomRef.child('players/' + uid);
      const found = await roomRef.child('host').get();
      if (closed) return;
      if (!found.exists()) return fail('No room with the code ' + code + '. Check it with the host.');

      listen(signedIn.db.ref('.info/connected'), snap => {
        if (!snap.val()) return events.onStatus(everJoined ? 'Connection lost. Reconnecting…' : 'Joining room ' + code + '…');
        me.onDisconnect().remove().catch(() => {});
        if (everJoined && hostHere) events.onStatus('');
      });
      listen(roomRef.child('host'), snap => {
        hostHere = snap.exists();
        clearTimeout(hostTimer);
        if (hostHere) return sit(0);
        events.onStatus('The host lost their connection. Waiting for them…');
        hostTimer = setTimeout(() => fail('The host left, so the room closed.'), HOST_WAIT);
      });
      let seated = false;
      listen(me, snap => {
        const seat = parse(snap.val());
        if (!seat) {
          if (seated) sit(1000);
          seated = false;
        } else if (seat.visit === visit) {
          seated = true;
        } else if (seated) {
          replaced = true;
          fail('This seat was opened in another tab.');
        }
      });
      await new Promise(resolve => {
        listen(roomRef.child('views/' + uid), snap => {
          const message = parse(snap.val());
          if (!message || message.visit !== visit) return;
          resolve();
          if (message.type === 'refused') return fail(message.text);
          if (message.type !== 'view') return;
          events.onStatus('');
          if (!everJoined) { everJoined = true; events.onReady(); }
          events.onView(message);
        });
      });
    }

    const room = {
      act(message) {
        if (roomRef && !closed) roomRef.child('moves/' + uid).push(JSON.stringify(message)).catch(() => {});
      },
      close() {
        if (closed) return;
        closed = true;
        clearTimeout(hostTimer);
        clearTimeout(sitTimer);
        stopListening.forEach(stop => stop());
        if (!me || replaced) return hangUp();
        withLimit(me.remove()).catch(() => {}).then(hangUp);
      }
    };
    openRooms++;
    events.onStatus('Joining room ' + code + '…');
    withLimit(open()).catch(error => fail(explain(error)));
    return room;
  }

  window.Network = { hostRoom, joinRoom };
})();
