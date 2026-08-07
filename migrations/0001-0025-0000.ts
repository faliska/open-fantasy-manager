import { Kysely, sql } from "kysely";

// Phase 5 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md, football-audit.md and
// Modules/predictionTypes.ts).
//
// Adds a per-league configurable prediction outcome type so leagues aren't
// implicitly locked into the home/away score model. The default value
// ("score") reproduces the existing behavior exactly, so every existing
// league keeps working unchanged after this migration.
export const defaultPredictionType = "score";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("predictionType", "varchar", (col) =>
      col.notNull().defaultTo(defaultPredictionType),
    )
    .execute();
  // Backfills existing rows explicitly (same rationale as 0001-0023-0000.ts:
  // SQLite's ADD COLUMN default isn't guaranteed to be visible to
  // already-cached prepared statements in every driver).
  await sql`UPDATE leagueSettings SET predictionType = ${defaultPredictionType} WHERE predictionType IS NULL`.execute(
    db,
  );
}
