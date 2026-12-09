import { Kysely } from "kysely";

// Season IDs come from each plugin, since the engine cannot infer a reliable
// season boundary from event dates or participant names.
// Existing historical rows remain NULL: their season cannot be recovered
// safely, and assigning them to the active season could reintroduce leakage.
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("seasonID", "varchar")
    .execute();
  await db.schema
    .alterTable("clubs")
    .addColumn("seasonID", "varchar")
    .execute();
  await db.schema
    .alterTable("futureClubs")
    .addColumn("seasonID", "varchar")
    .execute();
  await db.schema
    .alterTable("historicalClubs")
    .addColumn("seasonID", "varchar")
    .execute();
}
