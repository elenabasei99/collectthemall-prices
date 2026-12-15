# collectthemall-prices

Daily price files for [CollectThemAll](../CollectThemAll), built from Cardmarket's free
[price guide and product catalogue downloads](https://news.cardmarket.com/en/Magic/were-making-the-price-guide-and-product-catalogue-available-for-download)
(the browser can't read those directly, and they are large). Only public Cardmarket prices live here.

A GitHub Action (`.github/workflows/prices.yml`) runs every morning, rebuilds the files and commits them when they change.
Run it by hand from the repository's **Actions** tab ("Daily prices" → "Run workflow").

| File | What |
| --- | --- |
| `data/onepiece.json` | One Piece singles by card code: `en` and `ja` (Cardmarket "Non-English") lists of versions in product order (normal, then parallels), each `[idProduct, trend, avg30, low]` in EUR |
| `data/sealed.json` | Pokémon and One Piece sealed products: `[idProduct, game, name, category, trend, avg30, low]` |
| `data/onepiece-printings.json` | One Piece printings (additive, nothing reads it yet): `printings[pid]` with the OPTCG record (`img`, `name`, `cat`, `usd` as a reference only) and, per market (`en` English; `ja` the "Non-English" print; `as` the "Asia Region Legal" print; for `ja` and `as` the language of the cards is NOT proven (Cardmarket offers Japanese, Chinese and Korean on both): they are uncertain unless the pin says `langVerified: ["ja"]`, which writes `lv: 1` on the link; `q` is only how sure the printing is), a frozen Cardmarket link `{p: idProduct, q: confirmed|estimated, m: pin|sole|rank, ev: usd|cross-market for rank, since, r: price row}`. Ids are `op1:<set>:<imageId>[:<labels>]`. Links never move with prices; only `scripts/printingPins.json` changes one. Promos and reprints are linked only when one printing meets one product, never by rank; ja/as rank pairing is for standard and alternate printings of a set's own code, with the evidence on the link. `scripts/expansionClass.mjs` tells Cardmarket's expansions apart by box names (english, non-english, japanese, asia, pre-errata); the report's `expansions` lists each with its first day and price level against its English twin |
| `data/onepiece-corrections.json` | Days on which the Cardmarket product behind a version of a card changed (a classification fixed, a version paired differently): `{day, built, code|by, lang, v, from, to}` (`built` is also in `onepiece.json`: an app applies an entry only to prices built at or after it) with `[idProduct, trend, avg30]`, kept 120 days. The app keeps their effect out of the market change on the Value screen. A prefix spread over two releases (OP14-EB04 / OP15-EB04) is priced from each; an unpinned link to a product of another market than its slot is freed and matched again (`wrongMarket` in the report; a pin is kept and listed in `marketMismatch`) |
| `data/onepiece-printings-history.json` | Permanent ledger (append-only): every printing-to-product link and every alias ever made, closed with a day and a reason when it stops being current, never deleted; printings dropped from the catalogue after 180 days are kept in `retired`. The active file forgets after 30/180 days, this one does not |
| `data/onepiece-printings-report.json` | Coverage by language, category and confidence, the unmatched cases, rename candidates and `contradictions` (estimated English links whose price evidence now disagrees; reported, never changed) |
| `data/pokemon/pokemon-printings.json` | Pokémon printings (additive, nothing reads it yet): per catalogue family (`en`: English and Italian, `ja`: Japanese and Traditional Chinese) every card's status per set (`s` one documented print, `l` listed in `prints`, `f` finishes only, `n` no variant data; a card in none is *absent*, never a standard print) and `prints["<family>:<card id>"]`: `p[]` prints (`x` subtype.stamps.foil.size, `sub`, `st`, `fo`, `sz`) with `f[finish] = { cm, col n/h, flt firstEd/reverse, q, v, today, pin, gone }`, `lg` the print the legacy row prices, `fe` the legacy firstEdition mapping. PID `pk1:<family>:<card id>[:<print>]`. TCGdex's own variant objects, no price pairing; links frozen in yesterday's file (`pokemonPrintingPins.json`, `pokemonPrintingAliases.json` reviewed by hand). |
| `data/pokemon/pokemon-printings-report.json` | Counts per family, every flag with its cards (shared products, corrected products, conflicts), suggested renames, carried prints. |
| `data/meta.json` | Date of the Cardmarket prices and counts |
| `data/history/<date>.csv` | Weekly snapshot of trend prices (One Piece singles and sealed) |

Printing ids and links: `scripts/printingPins.json` (`{pid: {en?: idProduct, ja?: idProduct}}`, checked by hand), `printingAliases.json` (old pid → new pid after OPTCG renames a version; the build only lists candidates), `printingReviews.json` (OPTCG duplicate listings verified as one printing) and `printingPriority.json` (owned or wishlisted pids, listed first among the unmatched).

Pokémon singles are not here: the app reads their Cardmarket prices from TCGdex.

```bash
node scripts/build.mjs                 # download and build
node scripts/build.mjs --from <dir>    # build from already downloaded files
node --test scripts/                   # tests
```
