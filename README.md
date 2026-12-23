# Duskwing

A fantasy trick-taking card game for 2 to 6 players (best with 3 or more). Bid how many tricks you'll take, then take exactly that many. It is plain HTML, CSS and JavaScript with no build step, no player accounts and no server to run. Online rooms use a free Firebase project.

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

## Set up online rooms (once)

Do these in order. The database has to exist before step 4, or its address will be missing from your settings.

1. **Project.** At [console.firebase.google.com](https://console.firebase.google.com), create a project. Google Analytics is not needed, and neither is a paid plan.
2. **Database.** Go to **Databases & Storage > Realtime Database > Create database**. Pick the **United States** location and **Locked mode**. Then open its **Rules** tab, replace everything there with the contents of `database.rules.json`, and choose **Publish**.
3. **Sign-in.** Go to **Security > Authentication > Sign-in method** and enable **Anonymous**. Players never see a sign-in; it gives each browser tab an id so the rules can keep hands private.
4. **Settings.** In **Project settings > General > Your apps**, add a web app (the `</>` icon). Copy the values from the `firebaseConfig` it shows into `firebase-config.js`, including `databaseURL`.
5. Commit `firebase-config.js` to the repository. Firebase web settings are meant to be public. GitHub may still send an alert about the `apiKey`; the published rules are what protect the database.

## If players can't connect

The game shows a message saying what went wrong. If it says the service can't be reached, the network may be blocking `firebaseio.com`, `identitytoolkit.googleapis.com` or `securetoken.googleapis.com`.

- The free plan allows 100 connections at once. Each open player tab in a room uses one.
- Firebase limits new anonymous sign-ups from one internet address over a short time, and a whole school may share one address. Each new tab counts; a refresh does not. You can raise the limit temporarily under **Security > Authentication > Sign-in method**.

Names and moves pass through your Firebase project while a room is open, and the room is deleted when the host leaves. Players cannot see each other's IP addresses or hands. The host's browser holds every hand, so a determined host could look.

## Files

| File | What it does |
| --- | --- |
| `rules.js` | Deck, tricks, scoring and bots. No screen or network code. |
| `network.js` | Rooms, joining, reconnecting and turn timing. |
| `ui.js` | Draws the screens and the card art. |
| `style.css` | Colors and layout. |
| `test.js` | Rule checks. Run with `node test.js`. |
| `firebase-config.js` | Your Firebase project's settings. |
| `database.rules.json` | Who may read and write what. Paste into Firebase. |
| `vendor/firebase-*.js` | Firebase 13.5.1, Apache 2.0 license. |

Easy things to change: suit names, card counts and `roundScore` in `rules.js`; colors at the top of `style.css`; `TURN_LIMIT` in `network.js`.

After changing a file, raise the `?v=3` numbers in `index.html` so browsers load the new version.
