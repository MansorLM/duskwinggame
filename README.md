# Duskwing

A fantasy trick-taking card game for 2 to 6 players (best with 3 or more). Bid how many tricks you'll take, then take exactly that many. It is plain HTML, CSS and JavaScript with no build step, no accounts and no server to run.

## Put it on GitHub Pages

1. Create a new **public** repository on GitHub.
2. Choose **Add file > Upload files**. Drag in everything inside this folder, including the `vendor` folder, and commit. `index.html` must sit at the top level of the repository.
3. Go to **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute or two the game is at `https://YOUR-USERNAME.github.io/YOUR-REPO/`.

## Play

One person chooses **Make a room** and shares the code or invite link. Everyone else opens the same site and joins. Empty seats can be filled with bots, and **Practice with bots** needs no other players.

- Keep the host's tab open. The host's browser runs the game, so closing or refreshing it ends the game.
- Guests can refresh and get their seat back. A bot plays for them while they are gone.
- Online turns have a 60-second limit, after which a bot makes that move.

## Rules in short

- 60 cards: four suits numbered 1 to 13, four Sorcerers (always win) and four Fools (always lose).
- One card each in round 1, two in round 2, and so on. A full game lasts until the deck runs out: 20 rounds with 3 players, 15 with 4, 12 with 5, 10 with 6. Two-player games stop at 20.
- Exact bid: 20 points plus 10 per trick. Missed bid: lose 10 per trick over or under.

## If players can't connect

Rooms use [PeerJS](https://peerjs.com), whose free public service introduces the browsers to each other. After that they talk directly over WebRTC. Some school and office networks block this. Test on your network before planning around it.

To use your own PeerJS server, add this to `index.html` above the `network.js` line:

```html
<script>window.DUSKWING_PEER_OPTIONS = { host: 'peer.example.com', port: 443, path: '/', secure: true };</script>
```

Players connect directly, so a technically minded player could see another player's IP address. The host's browser also holds every hand, so a determined host could look.

## Files

| File | What it does |
| --- | --- |
| `rules.js` | Deck, tricks, scoring and bots. No screen or network code. |
| `network.js` | Rooms, joining, reconnecting and turn timing. |
| `ui.js` | Draws the screens and the card art. |
| `style.css` | Colors and layout. |
| `test.js` | Rule checks. Run with `node test.js`. |
| `vendor/peerjs.min.js` | PeerJS, MIT license. |

test

Easy things to change: suit names, card counts and `roundScore` in `rules.js`; colors at the top of `style.css`; `TURN_LIMIT` in `network.js`.

After changing a file, raise the `?v=2` numbers in `index.html` so browsers load the new version.
