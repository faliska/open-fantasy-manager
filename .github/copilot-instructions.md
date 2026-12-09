# Copilot Instructions — Fantasy Manager

## Project overview

Fantasy Manager is a Next.js (App/Pages Router hybrid, TypeScript) self-hosted
fantasy manager. Data is stored via **Kysely** (`Modules/database.ts`,
generated types in `types/db.ts`). External data sources (leagues) are
provided by **plugins** in `store/*` following the contract in
`types/data.ts` (see the plugin template repo
[fantasy-manager-plugin-template](https://github.com/lukasdotcom/fantasy-manager-plugin-template)).

Key commands (see `package.json`):

- `npm run test:cli` — run the Jest suite once (use this for validation, not `npm run test` which watches).
- `npm run lint` — ESLint (`--max-warnings 0`).
- `npm run pretty` / `npm run format` — Prettier check / write.
- `npm run dbtypes` / `npm run dbtypes:check` — regenerate/verify `types/db.ts` from `test.db` after a migration change.
- Migrations live in `migrations/*.ts`. Existing files follow the pattern
  `<appFromVersion>-<schemaVersion>-<subVersion>.ts` (e.g. `0001-0022-0000.ts`);
  match the naming of the existing files and add a **new** migration for any
  schema change instead of editing old ones.

## Current goal: generalize the engine beyond football

**Objective:** evolve Fantasy Manager from a football-only fantasy engine into
a fully generic engine capable of hosting a fantasy game for **any sport,
any sporting event, and any non-sporting competition or event** — e.g.
cycling (stage race points), basketball (5-player lineup, no bench
positions like GK), Formula 1 (driver + constructor picks, race-by-race
scoring), golf (individual scoring, no "clubs"/matches at all), tennis
(individual players, tournament brackets), athletics/Olympics (medal
tables, individual events), and non-sport competitions such as the
**Eurovision Song Contest** (countries/acts instead of clubs/players,
jury+televote scoring instead of match points), reality shows, award
shows, esports tournaments, or any other competitive event with
participants and scored outcomes. The engine must not assume "sport" at
all — the only true invariants are "participants compete in scored
events over a season" and "users draft a personal fantasy squad from
those participants."

**Core invariant to preserve — do not design this away:** no matter how
far the generalization goes, every league/competition/season/event must
keep:

- A pool of **participants** configured per league/season/event — these
  may be clubs, national teams, countries, individual athletes, drivers,
  cyclists, golfers, singers/acts, contestants, etc. Naming and shape are
  generalized, but the concept of "the roster of entities you can pick
  from, scoped to this specific league/season/event" is mandatory.
- A concept of **team/squad ownership**: each user builds their **own**
  fantasy squad by **choosing among the participants made available** for
  that league/season/event (subject to budget, roster-slot, and
  formation/roster-requirement rules). This "pick your squad from what's
  available" mechanic is the core gameplay loop and must survive every
  phase of the generalization unchanged in spirit, even as the underlying
  entity types (club vs. country vs. athlete vs. act) become
  configurable.
- Scoring tied to **events/rounds** (matches, race stages, tournament
  rounds, voting nights, heats) that participants take part in, with
  points awarded per event and aggregated per season — this replaces the
  football-only "match" concept but keeps the same event → points →
  squad-total pipeline.

This is a **long-running, multi-phase effort**. Do not attempt to do it all
in one PR. Always check with the user which phase/task is in scope before
making sweeping schema changes.

### Why the current design is football-specific

These are the concrete places that hard-code football semantics. Any
generalization work touches (a subset of) these:

1. **`position` type** — `types/database.ts`:
   `export type position = "bench" | "gk" | "def" | "mid" | "att";`
   **Important:** this union is enforced **only in the hand-written
   application-level TypeScript type** (`types/database.ts`). It is **not** a
   SQL enum — SQLite has no native ENUM, and every `position` column is
   declared `varchar` in the migrations (see `0001-0021-0000.ts` /
   `0001-0022-0000.ts`), so the generated `types/db.ts` already exposes
   `position: string`. The football-specific constraint therefore lives in
   the TS layer and in application logic, not in the database schema. The
   union appears across many tables/interfaces — `squad`, `players`,
   `transfers`, `historicalSquad`, `historicalPlayers`, `historicalTransfers`
   — and can't represent e.g. F1 driver/constructor slots, an Eurovision
   "country pick", or a cycling "GC/sprinter/climber" slot.
2. **Formation logic** — `pages/[league]/squad.tsx` and
   `scripts/calcPoints.ts` (`top11()`) hard-code the 4 outfield position
   buckets (`["gk", "def", "mid", "att"]`) and a formation array
   `[gk, def, mid, att]` of fixed length 4.
3. **Clubs / matches model** — `types` `clubs`, `historicalClubs`,
   `futureClubs` assume two opposing "clubs" playing a scored match with a
   `gameStart`/`gameEnd` window. This doesn't fit individual-athlete sports
   (golf, F1 driver standings) or non-match competitions (Eurovision). The
   underlying concept — "a participant entity a user can draft into their
   squad" — is correct and must be kept; only the shape (club vs. country
   vs. individual athlete vs. act) and the "match" framing need to become
   generic.
4. **Predictions** — `calcPredicitionPointsRaw` in `scripts/calcPoints.ts`
   assumes a home/away score to predict. Needs to generalize to "predict an
   outcome" (e.g. stage winner, pole position, Eurovision winner) rather
   than a numeric score pair.
5. **Plugin contract** (`types/data.ts`) — `players[]`/`clubs[]` with
   `position: string` (free text is already allowed here!) and
   `club`/`opponent`/`gameStart`/`gameEnd`. The plugin contract is closer to
   generic than the DB layer already; the DB layer is the main bottleneck.

**Plugin store ownership:** `store/` contains plugin sources and a
`default_store.json` manifest. The current manifest lists remote plugin
definitions in the third-party `Lukasdotcom/fantasy-manager` repo (Bundesliga,
EPL, WorldCup2026), and `scripts/startup.ts` fetches that third party's store
manifest directly. Eurovision's plugin manifest also points to files in that
third-party repo; those URLs must not be assumed available. The planned default
is a **self-managed store published from this repository**, replacing the
third-party default store, not publishing our plugins to it. Until that work
is implemented, the existing startup behavior and URLs are unchanged.
When validating backward compatibility, confirm which existing plugin source
(third-party store vs. local/test plugin) is in scope.

### Target design (high level)

Introduce a **competition type / ruleset abstraction** so each plugin
(league/competition) declares its own roster shape and scoring model
instead of relying on the fixed football enum:

- Replace the fixed `position` union with a **per-league configurable list
  of roster slots** (e.g. `leagueSettings.rosterSlots` = JSON like
  `[{ "key": "gk", "label": "Goalkeeper", "count": 1 }, ...]` or, for F1,
  `[{ "key": "driver", "count": 2 }, { "key": "constructor", "count": 1 }]`).
  `position` in `squad`/`players`/`transfers` is **already a free-form
  `varchar`/`string` at the DB level**, so this is primarily (a) removing the
  hard-coded union from the `types/database.ts` TS layer and (b) validating
  the string in application code against the league's configured slots. The
  genuinely new schema work is adding the per-league slot **configuration**
  (e.g. a `rosterSlots` column on `leagueSettings`), not changing the
  `position` columns themselves.
- Generalize "formation" to **"roster requirements"**: an array/object keyed
  by slot instead of a positional `[gk, def, mid, att]` tuple. Note
  `leagueUsers.formation` is **already a JSON string** (default `'[1,4,4,2]'`,
  a `varchar`), so this can be done additively by recognizing the legacy
  `[n,n,n,n]` array format alongside a new slot-keyed object, without a
  destructive column change.
- Generalize `clubs` into a neutral **"participant"** concept (club,
  national team, country, individual athlete, driver, act, contestant,
  ...) scoped to a league/season/event, and generalize matches into a
  neutral **"event"/"round"** concept (a scored unit of time: a match, a
  race stage, a tournament round, a voting night, a heat) so non-match
  competitions aren't forced into a home/away/opponent shape. Fields like
  `opponent`/`home`/`away` should become optional/sport-specific
  extensions, not core requirements. **The "user drafts a personal squad
  by picking among the participants available for that
  league/season/event" mechanic must not be removed or weakened** — it is
  the product's core gameplay loop, and every new participant shape must
  keep plugging into the same squad-building UI/flow.
- Generalize predictions from "home/away score" to a **pluggable outcome
  type** (exact score, winner, ranking/order, single winner pick) selected
  per league. The `predictions`, `futurePredictions`, and
  `historicalPredictions` tables currently store the outcome as separate
  `home`/`away` integer columns; prefer adding a generic outcome
  representation (e.g. an `outcome` JSON column + an `outcomeType`
  discriminator) **additively** rather than overloading `home`/`away` to
  encode winners/rankings.
- Keep the plugin contract (`types/data.ts`) as the stable public interface;
  extend it (additively, respecting semver-ish `min_version` rules used by
  plugins) rather than breaking it.

### Suggested phased roadmap

Each phase below records both what has **landed** and the **deferred
steps** that were intentionally left behind (per the "one phase per
PR/task" convention) so no follow-up work is lost. Treat every unchecked
`[ ]` deferred item as still-open scope.

1. **Audit & document** every place `position`, `formation`, `club`,
   `opponent`, `gameStart`/`gameEnd` are assumed to be football-shaped
   (types, migrations, Modules, pages, scripts, store plugins). Produce a
   checklist before touching schema. Be exhaustive: `position` alone appears
   in `players`, `squad`, `transfers`, `historicalPlayers`, `historicalSquad`,
   and `historicalTransfers`; `club`/`home`/`away`/`opponent` appear in
   `clubs`, `historicalClubs`, `futureClubs`, and the three `predictions`
   tables. Don't stop at the five example spots.
   - **Status: DONE** — delivered as `football-audit.md`.
   - Deferred steps: none.
2. **Type + validation change (formerly "schema migration"):** the
   football constraint on `position` lives in the **TS union in
   `types/database.ts` and in application logic**, not in a SQL enum (columns
   are already `varchar`). So this phase is mainly: drop/replace the union,
   validate `position` in app code against per-league config, and add the new
   `rosterSlots` **configuration** column to `leagueSettings`. This reclassifies
   the phase from "highest-risk destructive schema migration" to a
   **medium-risk, mostly-additive** change — but it still needs its own
   migration + PR because of the new config column and the app-wide type churn.
   - **Status: DONE** — migration `0001-0023-0000.ts` adds
     `leagueSettings.rosterSlots`; `Modules/rosterSlots.ts` centralizes
     parsing + `isValidPosition`; consumers updated.
   - Deferred steps still open:
     - [ ] There is **no admin UI** to edit a league's `rosterSlots`; the
           value only ever comes from the plugin default or a plugin's declared
           config (Phase 6 seam). Add a settings screen so a league admin can
           view/customize slots.
     - [ ] `position` is validated against slots in the squad/transfer read
           paths, but **write paths don't reject** an out-of-slot `position`
           coming from a malformed plugin payload in `scripts/update.ts`; add a
           guard that drops/normalizes unknown positions on ingest.
     - [ ] `locales/*.json` still key translations off the literal
           `gk/def/mid/att/bench` strings; custom slot labels fall back to the
           raw `label`. Add an i18n strategy for per-league custom slot labels
           (shared with Phase 3).
3. **Formation → roster requirements**: refactor `squad.tsx` and
   `calcPoints.ts`'s `top11()` to iterate over a league-configured list of
   slots instead of the hard-coded 4-position array.
   - **Status: DONE** — `parseFormation`/`Formation` (slot-keyed record,
     legacy `[n,n,n,n]` still parsed), `footballValidFormations`, and
     `top11()`/`squad.tsx`/`transfer.tsx`/squad API all iterate slots.
   - Deferred steps:
     - [x] Per-league formation rules define min/max per slot, lineup total,
           and an admin-selected default. Users edit their slot counts through
           the squad UI; legacy football formations remain available by default.
           First configuration migrates invalid formations, benches excess
           unlocked picks and rejects migrations requiring locked picks to move.
           Subsequent incompatible changes are rejected.
     - [x] New members inherit a configured, validated default formation.
     - [x] League creation requires valid formation rules for custom slots
           and assigns their default to the creator. Slot metadata is available
           after a successful plugin update; legacy football plugins retain
           their default formation without extra configuration.
     - [ ] Existing custom-slot leagues without configured rules still require
           an admin to configure them before formations can be changed.
4. **Participants + events/rounds abstraction**: introduce neutral
   "participant" (generalizing `clubs`) and "event/round" (generalizing
   matches) concepts that existing football entities can specialize into,
   without breaking existing football plugins (Bundesliga, EPL,
   WorldCup2026, Euro2024). Ensure the squad-building flow (user picks
   their team from the participants available in the current
   league/season/event) keeps working against the new abstraction.
   - **Status: PARTIAL** — migration `0001-0024-0000.ts` relaxed
     `home`/`opponent` to nullable on `clubs`/`historicalClubs`/`futureClubs`
     and `types/data.ts` documents them as optional two-sided-match
     extensions, so opponent-less participants (Eurovision) can be ingested.
   - Deferred steps still open:
     - [ ] **No neutral rename**: tables/interfaces are still literally named
           `clubs` and use `gameStart`/`gameEnd`; a future pass may introduce
           `participant`/`event` aliases (or at least neutral type names) so the
           domain language stops saying "club".
     - [ ] **`Modules/predictions.ts` still hard-codes `home = 1`** and
           self-joins each table to its `opponent` row — it returns `[]` for any
           non-`score` league instead of supporting opponent-less events. Rework
           the queries to a participant+event shape.
     - [ ] **`scripts/update.ts` still has two-sided pairing logic**
           (inferring `home` from the opponent row, `clubDone`/`gameDone` from
           overlap). Verify/refactor it against single-participant events (it
           currently works for Eurovision only because each participant is its
           own row with no opponent, but the pairing branches are untested for
           that shape).
     - [ ] Predictions UI (`pages/[league]/[user]/predictions/index.tsx`,
           `components/Prediction.tsx`) still assumes `home_team`/`away_team`;
           generalized in Phase 5's deferred UI work below.
5. **Predictions abstraction**: support outcome types beyond
   home/away score.
   - **Status: PARTIAL** — migration `0001-0025-0000.ts` adds
     `leagueSettings.predictionType`; `Modules/predictionTypes.ts` declares
     `score | winner | ranking` with `parsePredictionType` +
     `isImplementedPredictionType`; every scoring/read/save path guards on
     `isImplementedPredictionType`. **`score` (home/away), `winner` (single
     winner pick), and `ranking` (ordered picks) are implemented end-to-end.**
   - **`winner` outcome type — DONE (backend):** game model resolved as
     **both** per-league scopes (migration `0001-0026-0000.ts` adds
     `leagueSettings.winnerScope` = `event | overall`, plugin-declarable via
     the `types/data.ts` seam + `scripts/update.ts` + `pages/api/league`).
     The pick is a single participant reference stored in the `club` column of
     the prediction tables (`event` scope, reusing the existing archiving
     pipeline) or in the `data` table (`overall` scope, survives archiving) —
     **`home`/`away` are left null, honoring the "don't overload home/away"
     rule without needing an `outcome` JSON column**. Save path in
     `pages/api/predictions.ts` (`saveWinnerPick`); scoring in
     `calcPoints.ts` (`calcWinnerPredictionsPointsNow` +
     `calcHistoricalWinnerPredictionPoints`, `overall` awarded once on the
     final concluded matchday); migration `0001-0027-0000.ts` persists
     `gameStart` in current/historical predictions so event-scope picks and
     scoring are isolated by event; migration `0001-0028-0000.ts` adds
     plugin-declared `seasonID` to league settings and participant snapshots,
     and scopes overall scoring/pick keys to that season. Overall is not
     scored or saved when the plugin has not declared a season ID. Existing
     historical rows remain unassigned because their season cannot be
     recovered safely; pure helpers in
     `Modules/winnerPredictions.ts`; read side `get_winner_predictions` in
     `Modules/predictions.ts`. Tests in `scripts/winnerPredictions.spec.ts`.
   - **`ranking` outcome type — DONE:** migration `0001-0030-0000.ts` adds
     per-league scope, length, points per correct position, a persistent rule
     lock, and ordered predictions in `rankingPredictions`. Event and overall
     scoring use descending `teamScore`; ties occupy all tied positions.
     Overall picks require a plugin season ID. The first pick permanently locks
     scope, length and scoring weight; the existing deadline setting applies.
     Read, save, scoring, admin and UI paths are covered by
     `scripts/rankingPredictions.spec.ts`.
   - Deferred steps still open:
     - [x] **Winner ties**: any participant tied for the highest score is
           accepted as a correct pick; the read API exposes all tied leaders
           in `actualWinners` while retaining `actualWinner` for compatibility.
     - [x] **`winner` UI**: winner picks for events and overall seasons are
           available on the predictions page. League admins choose whether
           picks lock at the event/season start or remain editable; the default
           is to lock at the start and the API enforces the setting.
     - [x] **`ranking` outcome type end-to-end** (order-of-finish).
     - [x] Generalize prediction rendering through a typed outcome dispatcher
           with separate score, winner and ranking inputs.
     - [x] Per-league ranking points per correct position, separate from the
           football prediction weights.
6. **Reference plugins for non-football competitions**: once the above
   lands, build one plugin per new competition family as a proof of
   concept and regression guard — e.g. Formula 1, cycling (Grand Tour),
   golf, tennis, and Eurovision — under `store/`, following the plugin
   template. Each reference plugin must demonstrate the full loop: define
   its own participants (drivers, cyclists, countries/acts, ...), its own
   events/rounds and scoring, and let a user draft a personal squad from
   the participants available for that league/season/event.
   - **Status: PARTIAL** — the **config seam** is in place (`types/data.ts`
     plugin result may declare `rosterSlots`/`predictionType`/`winnerScope`/
     `seasonID`; `scripts/update.ts` applies + persists them per league type;
     `pages/api/league/index.ts` seeds new leagues from them). The
     **Eurovision** reference plugin (`store/Eurovision/`) is built and
     tested (`store/Eurovision/eurovision.spec.ts`): countries/acts as
     participants with no opponent/home, odds-tier roster slots, single
     voting-night event, `predictionType: "winner"` declared. Core loop
     (participant → squad → per-event fantasy scoring) verified.
   - Deferred steps still open:
     - [ ] **Formula 1** reference plugin (driver + constructor roster
           slots, race-by-race scoring, race-winner prediction).
     - [ ] **Cycling (Grand Tour)** reference plugin: the local Giro prototype
           uses official stage results, manual GC/sprinter/climber roles and a
           Wikidata comparison. Publication through the self-managed store,
           withdrawal tracking, missed-stage recovery and edition rollover
           remain open; see `store/Giro/README.md`.
     - [ ] **Golf** reference plugin (individual athletes, tournament rounds,
           no matches).
     - [ ] **Tennis** reference plugin (individual players, bracket rounds).
     - [ ] **Establish a self-managed default store** hosted in this repository
           and replace the third-party default store used by `scripts/startup.ts`.
           Define the publication branch/release strategy and stable URLs before
           changing the manifest or startup behavior.
     - [ ] **Publish Eurovision in the self-managed store**: update its manifest
           file URLs and add its published manifest URL to `store/default_store.json`
           only after all referenced files are available at the chosen URLs.
     - [ ] Preserve existing installations and plugin settings when switching
           defaults. Decide how existing football plugins are made available in
           the new store, and test discovery, installation, upgrades and store
           failures without assuming control of third-party resources.
     - [x] Eurovision's `predictionType: "winner"` is supported by scoring
           and the winner-pick UI. Publishing and custom-formation editing
           remain open.
7. Update `leagues.md`, the plugin template docs, and add/adjust Jest
   tests (`scripts/calcPoints.spec.ts` and friends) for every phase.
   - **Status: PARTIAL** — Jest coverage exists for the generalized modules
     via `store/Eurovision/eurovision.spec.ts`.
   - Deferred steps still open:
     - [ ] Update `leagues.md` to document non-football competitions and the
           new plugin-declared `rosterSlots`/`predictionType`/`winnerScope`/
           `seasonID` settings.
     - [ ] Document the self-managed store's publication and maintenance process,
           including manifest/file URLs and the default-store transition.
     - [ ] Update the plugin template repo docs
           (`fantasy-manager-plugin-template`) for the additive contract fields.
     - [ ] Add non-football fixtures/assertions to `scripts/calcPoints.spec.ts`
           (e.g. a slot-generic `top11()` case) alongside the football ones.
     - [ ] Add Cypress e2e coverage for a non-football league
           (squad-building + predictions) mirroring `cypress/e2e/predictions.cy.js`.
     - [ ] `locales/*` entries for the new/custom slot labels and prediction
           types (shared with Phases 2/3).

### Working conventions for this effort

- **Backward compatibility matters**: existing installs and existing
  plugins (Bundesliga, EPL, WorldCup2026, Euro2024, Bundesliga_Testing)
  must keep working after each phase. Prefer additive schema changes +
  migrations over destructive ones.
- **The squad-building loop is untouchable in spirit**: whatever shape
  "participant" and "event" generalize into, a user must still be able to
  build their own fantasy team by choosing among the participants
  available for the specific league/season/event they're playing. Treat
  this as a regression to catch in every phase's tests, not just a nice
  UX detail.
- **One phase per PR/task.** Each phase above should be small enough to
  review and test independently; do not combine schema changes with
  UI/formation refactors in the same change unless necessary.
- Any DB schema change requires a new file in `migrations/` plus running
  `npm run dbtypes` to refresh `types/db.ts`.
- Always run `npm run test:cli` and `npm run lint` before considering a
  phase complete.
- When in doubt about scope for "generalize to any sport", ask the user
  which phase/sport to target rather than assuming the full roadmap should
  be implemented at once.
