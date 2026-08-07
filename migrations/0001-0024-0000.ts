import { Kysely, sql } from "kysely";

// Phase 4 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and football-audit.md).
//
// Generalizes the `clubs` / `historicalClubs` / `futureClubs` tables from a
// strictly two-sided-match model into a neutral "participant + event" model:
//
//   - `clubs` is now the pool of PARTICIPANTS a user can draft into their
//     squad (clubs, national teams, countries, individual athletes, drivers,
//     acts, contestants, ...). It stays scoped per league.
//   - `gameStart` / `gameEnd` remain the generic EVENT / ROUND time window (a
//     match, a race stage, a tournament round, a voting night, a heat), so
//     they keep their NOT NULL constraint — every scored unit has a time.
//   - `opponent` / `home` / `teamScore` / `opponentScore` are football /
//     two-sided-match EXTENSION fields. Individual-competitor competitions
//     (golf, F1 driver standings, Eurovision, ...) have no natural opponent
//     or "home" side, so this migration relaxes their NOT NULL constraints:
//       * `home`     -> nullable on clubs, historicalClubs, futureClubs
//       * `opponent` -> nullable on futureClubs (already nullable on the
//                       other two tables)
//
// This is purely additive/relaxing: every existing football league keeps
// working unchanged because football plugins always provide `home` and
// `opponent`. SQLite cannot drop a NOT NULL constraint in place, so we use
// the established rename -> recreate -> copy -> drop pattern (same approach
// used in migration 0001-0022-0000.ts).
export async function up(db: Kysely<unknown>): Promise<void> {
  // ----- clubs -------------------------------------------------------------
  await db.schema.alterTable("clubs").renameTo("clubs2").execute();
  await db.schema
    .createTable("clubs")
    .addColumn("club", "varchar", (col) => col.notNull())
    .addColumn("fullName", "varchar")
    .addColumn("gameStart", "integer", (col) => col.notNull())
    .addColumn("gameEnd", "integer", (col) => col.notNull())
    .addColumn("opponent", "varchar")
    .addColumn("teamScore", "integer")
    .addColumn("opponentScore", "integer")
    .addColumn("league", "varchar", (col) => col.notNull())
    .addColumn("home", "boolean")
    .addColumn("exists", "boolean", (col) => col.notNull().defaultTo(true))
    .addPrimaryKeyConstraint("clubs_pkey", ["club", "league"])
    .execute();
  await sql`INSERT INTO clubs (club, gameStart, gameEnd, opponent, teamScore, opponentScore, league, home, "exists",
                               fullName)
            SELECT club,
                   gameStart,
                   gameEnd,
                   opponent,
                   teamScore,
                   opponentScore,
                   league,
                   home,
                   COALESCE("exists", true),
                   fullName
            FROM clubs2`.execute(db);
  await db.schema.dropTable("clubs2").execute();

  // ----- historicalClubs ---------------------------------------------------
  await db.schema
    .alterTable("historicalClubs")
    .renameTo("historicalClubs2")
    .execute();
  await db.schema
    .createTable("historicalClubs")
    .addColumn("club", "varchar", (col) => col.notNull())
    .addColumn("fullName", "varchar")
    .addColumn("gameStart", "integer", (col) => col.notNull())
    .addColumn("opponent", "varchar")
    .addColumn("teamScore", "integer")
    .addColumn("opponentScore", "integer")
    .addColumn("league", "varchar", (col) => col.notNull())
    .addColumn("home", "boolean")
    .addColumn("time", "integer", (col) => col.notNull())
    .addColumn("exists", "boolean", (col) => col.notNull().defaultTo(true))
    .addPrimaryKeyConstraint("historicalClubs_pkey", ["club", "league", "time"])
    .execute();
  await sql`INSERT INTO historicalClubs (club, opponent, teamScore, opponentScore, league, home, time, "exists",
                                         fullName, gameStart)
            SELECT club,
                   opponent,
                   teamScore,
                   opponentScore,
                   league,
                   home,
                   time,
                   COALESCE("exists", true),
                   fullName,
                   gameStart
            FROM historicalClubs2`.execute(db);
  await db.schema.dropTable("historicalClubs2").execute();
  // Recreate the index that lived on historicalClubs (dropped with the table).
  await db.schema
    .createIndex("clubs_club_league")
    .on("historicalClubs")
    .columns(["club", "league"])
    .execute();

  // ----- futureClubs -------------------------------------------------------
  await db.schema.alterTable("futureClubs").renameTo("futureClubs2").execute();
  await db.schema
    .createTable("futureClubs")
    .addColumn("club", "varchar", (col) => col.notNull())
    .addColumn("fullName", "varchar")
    .addColumn("gameStart", "integer", (col) => col.notNull())
    .addColumn("opponent", "varchar")
    .addColumn("league", "varchar", (col) => col.notNull())
    .addColumn("home", "boolean")
    .addPrimaryKeyConstraint("futureClubs_pkey", [
      "club",
      "league",
      "gameStart",
    ])
    .execute();
  await sql`INSERT INTO futureClubs (club, fullName, gameStart, opponent, league, home)
            SELECT club, fullName, gameStart, opponent, league, home
            FROM futureClubs2`.execute(db);
  await db.schema.dropTable("futureClubs2").execute();
}
