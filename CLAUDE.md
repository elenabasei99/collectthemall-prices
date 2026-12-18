# collectthemall-prices: notes for Claude

Daily price files for the CollectThemAll app. The app's notes are in `../CollectThemAll/CLAUDE.md` (section "Prices: data and repo"); read that first.

- The Action "Daily prices" (`.github/workflows/prices.yml`, cron 02:17 and 07:43 UTC, often hours late) runs `node scripts/build.mjs` and commits `data/`.
  - `data/meta.json` says which parts were updated (`parts`, `allPartsUpdated`).
  - A part that fails keeps yesterday's file and adds a `::warning` annotation.
- **Build locally:** `source ~/.nvm/nvm.sh && node scripts/build.mjs --from <folder with Cardmarket files>`. Set `TCGDEX_DIR` to reuse a TCGdex clone. It takes about 3.5 min and rewrites `data/`.
- **Tests:** `node --test scripts/*.test.mjs`. List every new test file in the workflow's test step too.
- The bot commits daily: `git pull` before committing. **Push only when Elena says so.**
- **Changing formats:** price rows only ever get new columns at the end (older app versions read them). When a file changes in a way the app needs at once, raise the app's version constant for that file (e.g. `ONE_PIECE_FILE_VERSION` in `src/services/cmPrices.ts`).
- **Build ids and sources (2026-12-18):** `meta.json` format 2: `buildId`, `published`, `sources` (every source listed, `null` = not read by this build), `sourceDates`. `onepiece.json`, `onepiece-printings.json` and `ja.json` carry `buildId`. `ja.json` rows end with `eurType` (m market, d mid, l low = an asking price).
- **Snapshots and rollback:** `scripts/snapshots.mjs` keeps the last build of each of the three previous Cardmarket days as branches `snapshot-1..3` (rotated in the Publish step before `data` is replaced). To undo a bad publication: Actions → Daily prices → Run workflow, `rollback` = 1, 2 or 3. The next scheduled run builds from the restored data again.
