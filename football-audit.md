# Football-specific assumptions audit (Phase 1)

This document is the Phase 1 deliverable of the "generalize the engine beyond
football" effort described in `.github/copilot-instructions.md`. It lists
every place in the codebase that currently assumes football semantics —
fixed `position` values, a 4-slot formation, home/away matches, and
home/away-score predictions — so later phases can be scoped and reviewed
against a complete checklist instead of ad-hoc discovery.

Legend for **Constraint level**:

- **DB (hard)** — enforced by the SQL schema (NOT NULL, generated column, etc.)
- **DB (soft)** — a `varchar`/JSON column that _conventionally_ holds
  football-shaped values but isn't constrained by SQL itself
- **TS type** — enforced only by a hand-written TypeScript union/interface
- **App logic** — hard-coded in application code (arrays, string literals,
  switch statements), independent of the DB schema

## 1. `position` (bench/gk/def/mid/att)

| Location                                                                                               | What it does                                                                                                                                                                                                 | Constraint level                                                                    |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `types/database.ts` — `export type position = "bench" \| "gk" \| "def" \| "mid" \| "att"`              | Declares the football position union used by `players`, `squad`, `transfers` interfaces                                                                                                                      | TS type                                                                             |
| `migrations/0001-0021-0000.ts`, `0001-0022-0000.ts`                                                    | `.addColumn("position", "varchar", ...)` on `players`, `squad`, `transfers`, `historicalSquad`, `historicalPlayers`, `historicalTransfers`                                                                   | DB (soft) — column is `varchar`, no CHECK constraint                                |
| `types/db.ts` (generated)                                                                              | `position: string` on the same 6 tables                                                                                                                                                                      | DB (soft), reflects the above                                                       |
| `types/data.ts` — plugin contract `players.position: string`                                           | Already free text                                                                                                                                                                                            | Already generic                                                                     |
| `scripts/calcPoints.ts:46` — `top11()`                                                                 | `const parts = ["gk", "def", "mid", "att"]`; indexes formation array by this fixed order                                                                                                                     | App logic                                                                           |
| `scripts/calcPoints.ts` — `calcUnstarredPoints`/`calcStarredPoints`                                    | Filters `position != "bench"`                                                                                                                                                                                | App logic (only assumes a "bench" sentinel exists)                                  |
| `scripts/update.ts`                                                                                    | Copies `position` from plugin data verbatim into `players`/`squad`/`transfers`/historical tables; also hard-codes `"bench"` as default position for new squad slots                                          | App logic                                                                           |
| `pages/[league]/squad.tsx:44-66,132-150`                                                               | Buckets squad members into `{att, mid, def, gk, bench}` object; membership check `e.position === "att" \|\| ... \|\| "bench"`                                                                                | App logic                                                                           |
| `pages/[league]/transfer.tsx:97`                                                                       | `const positionList = ["gk", "def", "mid", "att"]` drives the position filter checkboxes                                                                                                                     | App logic                                                                           |
| `pages/api/squad/[league].ts`                                                                          | `position_total` initialized as `{att:0, mid:0, def:0, gk:0}`; `switch(position){case "gk": ... case "att": ...}` when validating formation room; `positionOpen()` calls hard-code `"def"`, `"mid"`, `"att"` | App logic                                                                           |
| `pages/api/transfer/[league].ts`                                                                       | Uses `position` to validate transfers against formation slots (same 4-bucket assumption)                                                                                                                     | App logic                                                                           |
| `components/*` (e.g. player cards)                                                                     | Renders/localizes position labels; relies on the 5 known string values for translation keys (see `locales/*.json`)                                                                                           | App logic / i18n                                                                    |
| `store/Bundesliga*/`, `store/EPL/`, `store/WorldCup2026/`, `store/Euro2024/` plugin `.d.ts`/`index.ts` | Emit `position` as `"gk" \| "def" \| "mid" \| "att"` literal unions in their own types                                                                                                                       | App logic (plugin-side, but sets the convention new plugins are expected to follow) |

**Takeaway:** `position` is _not_ a SQL enum (confirmed: columns are plain
`varchar`); the constraint lives in the TS union (`types/database.ts`) and in
~10 places of app logic that hard-code the 4-bucket football ordering. Phase 2
should remove the union and centralize the "list of valid positions for this
league" concept instead of leaving it scattered.

## 2. Formation (4-slot `[gk, def, mid, att]`)

| Location                                              | What it does                                                                                                                                  | Constraint level |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `types/database.ts` — `leagueUsers.formation: string` | Stores formation as a JSON-encoded string (already free-form at the DB level)                                                                 | DB (soft)        |
| `migrations/0001-0022-0000.ts:173-186`                | `.addColumn("formation", "varchar", ...)` with default `'[1,4,4,2]'`                                                                          | DB (soft)        |
| `pages/api/squad/[league].ts:7-15`                    | `validFormations` hard-coded list of 7 arrays, all length-4 `[gk,def,mid,att]` tuples                                                         | App logic        |
| `pages/api/squad/[league].ts:86-110`                  | `position_total` computed only for `att/mid/def/gk`                                                                                           | App logic        |
| `pages/api/squad/[league].ts:220-256,395-425`         | Formation validation (`positionOpen`, `switch` on position index 0-3) assumes exactly 4 slots in fixed order                                  | App logic        |
| `pages/[league]/squad.tsx:75-80,132-135,340`          | `formation[0]`..`formation[3]` indexed positionally to know how many gk/def/mid/att slots remain; renders `validFormations` as literal tuples | App logic        |
| `scripts/calcPoints.ts:5-59` — `top11()`              | Parses `formation` JSON, decrements `formation[parts.indexOf(position)]` to decide starters vs. bench                                         | App logic        |

**Takeaway:** the formation value itself is already a JSON string (not a
rigid DB structure), so Phase 3 ("formation → roster requirements") is mostly
an app-logic refactor (replace positional array indexing with a keyed
lookup), not a schema change. Backward compat needs to keep parsing the
legacy `[n,n,n,n]` array shape for existing leagues.

## 3. `clubs` / matches (opponent, home/away, gameStart/gameEnd)

| Location                                                                               | What it does                                                                                                                                                                                                                  | Constraint level                                                                                                                                                                |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types/database.ts` — `clubs`, `historicalClubs`, `futureClubs`                        | Interfaces require `opponent`, `gameStart`/`gameEnd`, `home: boolean`, `teamScore`/`opponentScore`                                                                                                                            | TS type                                                                                                                                                                         |
| `migrations/0001-0021-0000.ts`, `0001-0022-0000.ts`                                    | Creates `clubs`/`historicalClubs`/`futureClubs` tables with those columns (`opponent`, `gameStart`, `gameEnd`, `home`, `teamScore`, `opponentScore` all present, several `NOT NULL`)                                          | DB (hard) — several columns are `NOT NULL` with no default, so a "no opponent" participant (individual athlete, F1 driver) cannot currently be inserted without a schema change |
| `types/data.ts` — plugin contract `clubs`                                              | `opponent?`, `home?` are optional already, `gameStart`/`gameEnd` still required                                                                                                                                               | Partially generic                                                                                                                                                               |
| `scripts/update.ts` (whole file, ~185 matches)                                         | Heavy home/away pairing logic: looks up the "opponent" row to infer `home` when not given, computes `clubDone`/`gameDone` from `gameStart`/`gameEnd` overlap, archives to `historicalClubs`/`futureClubs` with the same shape | App logic, tightly coupled to 2-sided matches                                                                                                                                   |
| `scripts/calcPoints.ts` (`calcHistoricalPredictionPoints`, `calcPredictionsPointsNow`) | Reads `clubs`/`historicalClubs` filtered by `home = 1` to get "the home team's row" as the canonical per-match record                                                                                                         | App logic                                                                                                                                                                       |
| `Modules/predictions.ts` (whole file)                                                  | Three near-identical SQL queries (`clubs`, `historicalClubs`, `futureClubs`) that self-join each table to its "opponent" row via `opponent = club` and require `home = 1` to dedupe fixtures                                  | App logic, hardest-coupled file to the 2-sided-match model                                                                                                                      |
| `pages/[league]/[user]/predictions/index.tsx`, `components/Prediction.tsx`             | Render `home_team`/`away_team`/`home_score`/`away_score` fields produced by `Modules/predictions.ts`                                                                                                                          | App logic (UI)                                                                                                                                                                  |
| `store/*/index.ts`, `store/*/clubs.d.ts`, `store/*/typeClubs.ts`                       | Plugin implementations all emit two-sided fixtures (`opponent`, `home`)                                                                                                                                                       | App logic (plugin-side convention)                                                                                                                                              |

**Takeaway:** this is the deepest football coupling in the codebase.
`Modules/predictions.ts` and `scripts/update.ts` assume every scored unit is a
match between exactly two participants, one of which is arbitrarily "home".
Individual-competitor sports (golf, F1 driver standings, Eurovision) have no
natural "opponent"/"home" — Phase 4 (participants + events/rounds
abstraction) will need to touch both files directly, not just the schema.

## 4. Predictions (home/away score)

| Location                                                                          | What it does                                                                                                                                | Constraint level                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `types/database.ts` — `predictions`, `futurePredictions`, `historicalPredictions` | `home: number`, `away: number` columns, no generic "outcome" concept                                                                        | TS type + DB (hard, columns are `NOT NULL`-ish via migration defaults) |
| `migrations/0001-0021-0000.ts`, `0001-0022-0000.ts`                               | Creates the three predictions tables with `home`/`away` integer columns                                                                     | DB (hard)                                                              |
| `scripts/calcPoints.ts:132-215` — `calcPredicitionPointsRaw`                      | Scoring logic explicitly compares `prediction.home`/`prediction.away` vs `game.home`/`game.away` for exact score / goal difference / winner | App logic                                                              |
| `pages/api/predictions.ts`                                                        | Reads/writes `home`/`away` fields directly                                                                                                  | App logic                                                              |
| `components/Prediction.tsx`                                                       | Input UI is two number fields labeled home/away                                                                                             | App logic (UI)                                                         |
| `leagueSettings.predictWinner/predictDifference/predictExact`                     | Scoring weights assume the 3 football-specific outcomes (winner / goal difference / exact score)                                            | TS type + DB (hard)                                                    |

**Takeaway:** predictions are the most narrowly football-shaped feature —
there's no "ranking" or "single winner pick" outcome type at all today. This
confirms Phase 5 needs a new outcome representation rather than reusing
`home`/`away`.

## 5. Store plugins (reference implementations)

| Plugin                     | Location                                                                                                                                                                                               | Notes                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Bundesliga                 | `store/Bundesliga/*`                                                                                                                                                                                   | Full football shape: `position` union in `.d.ts`, `clubs.d.ts` with opponent/home |
| Bundesliga_Testing         | `store/Bundesliga_Testing/*`                                                                                                                                                                           | Same shape, used for local/test fixtures                                          |
| EPL                        | `store/EPL/*`                                                                                                                                                                                          | Same shape                                                                        |
| WorldCup2026               | `store/WorldCup2026/*` (`typePlayers.ts`)                                                                                                                                                              | Same shape, tournament-style but still match-based                                |
| Euro2024                   | `store/Euro2024/*` (`typeClubs.ts`)                                                                                                                                                                    | Same shape                                                                        |
| `store/default_store.json` | Lists only remote URLs (Bundesliga, EPL, WorldCup2026) hosted in the upstream `Lukasdotcom/fantasy-manager` repo — Euro2024/Bundesliga_Testing are not in the default store shipped with this checkout | N/A                                                                               |

None of the five bundled plugins deviate from the two-sided-match,
4-position, home/away-prediction model — there is currently **no existing
plugin** that exercises any part of the plugin contract's already-generic
bits (free-text `position`, optional `opponent`/`home`). Phase 6's reference
plugins (F1, cycling, golf, tennis, Eurovision) will be the first real test of
that flexibility.

## 6. Tests, docs, and fixtures that encode the football shape

| Location                                                              | Notes                                                                                                                                                                        |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `scripts/calcPoints.spec.ts`                                          | Unit tests for `top11`, `calcPredicitionPointsRaw`, etc. — all fixtures use `gk/def/mid/att` and `home/away`                                                                 | Will need parallel non-football fixtures once Phases 2-5 land              |
| `sample/data1.json` … `data6.json` (+ `.games.json`)                  | Sample plugin payloads, all football-shaped (`club`, `opponent`, `home`, `position`)                                                                                         | Used by tests/dev seeding                                                  |
| `cypress/e2e/predictions.cy.js`, `predictions1.ts`, `predictions2.ts` | E2E tests exercise the home/away prediction UI                                                                                                                               | Same                                                                       |
| `locales/*.json`                                                      | Translation keys include the literal position/formation strings (`gk`, `def`, `mid`, `att`, `bench`)                                                                         | Needs a strategy for translating per-league custom slot labels (Phase 2/3) |
| `leagues.md`                                                          | Documents only football leagues (Bundesliga, EPL, World Cup 2026) and points to the plugin template — will need updating once non-football reference plugins exist (Phase 7) |                                                                            |

## Summary of scope for later phases

- **Phase 2** touches: `types/database.ts` (`position` union), `scripts/update.ts`,
  `scripts/calcPoints.ts`, `pages/[league]/squad.tsx`, `pages/[league]/transfer.tsx`,
  `pages/api/squad/[league].ts`, `pages/api/transfer/[league].ts`, plus a new
  `leagueSettings.rosterSlots`-style config column/migration.
- **Phase 3** touches: `pages/api/squad/[league].ts` (`validFormations`,
  `position_total`, formation validation switch), `pages/[league]/squad.tsx`
  (formation indexing/rendering), `scripts/calcPoints.ts` (`top11()`).
- **Phase 4** touches: `types/database.ts` (`clubs`/`historicalClubs`/`futureClubs`),
  their migrations, `scripts/update.ts` (majority of the file),
  `Modules/predictions.ts` (majority of the file), `types/data.ts` (plugin
  contract additions), and every store plugin if/when they adopt the new shape.
- **Phase 5** touches: `types/database.ts` (`predictions`/`futurePredictions`/
  `historicalPredictions`), their migrations, `scripts/calcPoints.ts`
  (`calcPredicitionPointsRaw` and callers), `pages/api/predictions.ts`,
  `components/Prediction.tsx`.
- **Phase 6** adds new plugins under `store/` (F1, cycling, golf, tennis,
  Eurovision) once Phases 2-5 land, as the first real exercise of the
  generalized model.
- **Phase 7** updates `leagues.md`, the plugin template docs, `locales/*`,
  and adds non-football fixtures/tests alongside the existing football ones
  in `scripts/calcPoints.spec.ts` and `cypress/e2e/*`.
