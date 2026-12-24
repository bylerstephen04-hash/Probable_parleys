# Probable Parleys

An NFL parlay calculator. It estimates each bet's real chance from sportsbook odds, team scoring and injuries, then suggests parlays that use one bet per game. These are estimates, not guarantees.

The site updates itself about every 20 minutes (GitHub sometimes starts the job late).

- `public/` is the page. `public/model.js` and `lib/model.cjs` are the same algorithm; change both together.
- `lib/refresh.mjs` is the update job and `lib/feeds.mjs` reads the feeds. `.github/workflows/site.yml` runs and publishes everything.
- The latest numbers and saved picks live on the `data` branch, which is replaced on every run.
- Team odds, injuries and scores come from ESPN's public feed, which is unofficial and could change.
- Player lines need a key from the-odds-api.com, saved as a repository secret named `ODDS_API_KEY`. Never put the key in a file here.

Test with `node test/test.mjs`. If betting stops being fun, call or text 1-800-GAMBLER.

## Usernames and saved slips
Slips are saved in the visitor's browser under a username (`public/accounts.js`). There are no passwords.

To make usernames unique for everyone and load slips on any device, connect a free Firebase Realtime Database:
1. At console.firebase.google.com create a project, then Build > Realtime Database > Create database (locked mode).
2. Open the Rules tab, paste in `database.rules.json` and publish.
3. Put the database address (`https://...firebaseio.com` or `https://...firebasedatabase.app`) in `CLOUD` at the top of `public/accounts.js`. The address is public by design; the rules limit what can be read and written.

Anyone who knows a username can open and change its slips.
