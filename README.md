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

## The 50% rule and other sports
The page only suggests parlays with an estimated chance above 50% (`MIN` in `public/model.js`), one pick per game.
`lib/sports.mjs` loads college football, NBA, men's and women's college basketball, NHL, MLB, WNBA and soccer from ESPN, one day at a time. ESPN rejects date ranges.
Outside the NFL the chance is the market's own estimate with the book's cut removed.
Each day's parlays are saved to `record.json` around 10 AM ET and graded from `results.json`. Older NFL parlays stay in `history.json` and don't count in the accuracy score.
