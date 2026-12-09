import { Kysely, sql } from "kysely";

// Preserve the event start on current and archived predictions so multiple
// rounds can be stored and scored independently for the same participant.
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable("predictions").renameTo("predictions2").execute();
  await db.schema
    .createTable("predictions")
    .addColumn("leagueID", "integer", (col) => col.notNull())
    .addColumn("user", "integer", (col) => col.notNull())
    .addColumn("club", "varchar", (col) => col.notNull())
    .addColumn("league", "varchar", (col) => col.notNull())
    .addColumn("gameStart", "integer", (col) => col.notNull().defaultTo(0))
    .addColumn("home", "integer")
    .addColumn("away", "integer")
    .addPrimaryKeyConstraint("predictions_pkey", [
      "leagueID",
      "user",
      "club",
      "gameStart",
    ])
    .execute();
  await sql`INSERT INTO predictions (leagueID, user, club, league, gameStart, home, away)
            SELECT leagueID,
                   user,
                   club,
                   league,
                   COALESCE((SELECT clubs.gameStart
                             FROM clubs
                             WHERE clubs.club = predictions2.club
                               AND clubs.league = predictions2.league), 0),
                   home,
                   away
            FROM predictions2`.execute(db);
  await db.schema.dropTable("predictions2").execute();

  await db.schema
    .alterTable("historicalPredictions")
    .renameTo("historicalPredictions2")
    .execute();
  await db.schema
    .createTable("historicalPredictions")
    .addColumn("matchday", "integer", (col) => col.notNull())
    .addColumn("leagueID", "integer", (col) => col.notNull())
    .addColumn("user", "integer", (col) => col.notNull())
    .addColumn("club", "varchar", (col) => col.notNull())
    .addColumn("league", "varchar", (col) => col.notNull())
    .addColumn("gameStart", "integer", (col) => col.notNull().defaultTo(0))
    .addColumn("home", "integer")
    .addColumn("away", "integer")
    .addPrimaryKeyConstraint("historicalPredictions_pkey", [
      "leagueID",
      "user",
      "club",
      "matchday",
      "gameStart",
    ])
    .execute();
  await sql`INSERT INTO historicalPredictions
              (matchday, leagueID, user, club, league, gameStart, home, away)
            SELECT matchday,
                   leagueID,
                   user,
                   club,
                   league,
                   COALESCE((
                     SELECT historicalClubs.gameStart
                     FROM historicalClubs
                     INNER JOIN points
                       ON points.leagueID = historicalPredictions2.leagueID
                      AND points.matchday = historicalPredictions2.matchday
                      AND points.time = historicalClubs.time
                     WHERE historicalClubs.club = historicalPredictions2.club
                       AND historicalClubs.league = historicalPredictions2.league
                     ORDER BY historicalClubs.time DESC
                     LIMIT 1
                   ), 0),
                   home,
                   away
            FROM historicalPredictions2
            WHERE 1 = 1
            ON CONFLICT DO NOTHING`.execute(db);
  await db.schema.dropTable("historicalPredictions2").execute();
}
