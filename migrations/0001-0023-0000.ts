import { Kysely, sql } from "kysely";

// Phase 2 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and football-audit.md).
//
// Adds a per-league configurable list of roster slots so that `position`
// values are no longer implicitly assumed to be the football
// bench/gk/def/mid/att set. The default value below reproduces the existing
// football behavior exactly, so every existing league keeps working
// unchanged after this migration.
export const defaultRosterSlots = JSON.stringify([
  { key: "gk", label: "Goalkeeper" },
  { key: "def", label: "Defender" },
  { key: "mid", label: "Midfielder" },
  { key: "att", label: "Attacker" },
]);

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("rosterSlots", "varchar", (col) =>
      col.notNull().defaultTo(defaultRosterSlots),
    )
    .execute();
  // Backfills existing rows explicitly since SQLite's ADD COLUMN default
  // only applies to the column definition, not guaranteed to be visible to
  // already-cached prepared statements in every driver.
  await sql`UPDATE leagueSettings SET rosterSlots = ${defaultRosterSlots} WHERE rosterSlots IS NULL`.execute(
    db,
  );
}
