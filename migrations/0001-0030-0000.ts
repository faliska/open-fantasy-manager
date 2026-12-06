import { Kysely } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("rankingScope", "varchar", (col) =>
      col.notNull().defaultTo("event"),
    )
    .execute();
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("rankingSize", "integer", (col) => col.notNull().defaultTo(3))
    .execute();
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("rankingPoints", "integer", (col) => col.notNull().defaultTo(1))
    .execute();
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("rankingLocked", "integer", (col) => col.notNull().defaultTo(0))
    .execute();
  await db.schema
    .createTable("rankingPredictions")
    .addColumn("leagueID", "integer", (col) => col.notNull())
    .addColumn("user", "integer", (col) => col.notNull())
    .addColumn("scope", "varchar", (col) => col.notNull())
    .addColumn("seasonID", "varchar", (col) => col.notNull())
    .addColumn("gameStart", "integer", (col) => col.notNull())
    .addColumn("outcome", "text", (col) => col.notNull())
    .addPrimaryKeyConstraint("rankingPredictions_pkey", [
      "leagueID",
      "user",
      "scope",
      "seasonID",
      "gameStart",
    ])
    .execute();
}
