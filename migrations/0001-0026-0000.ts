import { Kysely, sql } from "kysely";

// Phase 6 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md, football-audit.md and
// Modules/predictionTypes.ts).
//
// Adds a per-league configurable WINNER SCOPE, used only by leagues whose
// predictionType is "winner" (see 0001-0025-0000.ts). It decides what a
// "winner" pick means and when it is scored:
//
//   * "event"   — the user picks the winner of every event/round and is
//                 scored per event as each one concludes (e.g. a Formula 1
//                 race winner, each Eurovision semi-final).
//   * "overall" — the user picks a single overall/season winner once and is
//                 scored only when the whole competition has concluded (e.g.
//                 the Eurovision grand final winner, a season champion).
//
// The default ("event") is the safe generic choice and is irrelevant for
// leagues that keep the default "score" predictionType, so this migration is
// backward compatible for every existing league.
export const defaultWinnerScope = "event";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("winnerScope", "varchar", (col) =>
      col.notNull().defaultTo(defaultWinnerScope),
    )
    .execute();
  // Backfills existing rows explicitly (same rationale as 0001-0023-0000.ts /
  // 0001-0025-0000.ts: SQLite's ADD COLUMN default isn't guaranteed to be
  // visible to already-cached prepared statements in every driver).
  await sql`UPDATE leagueSettings SET winnerScope = ${defaultWinnerScope} WHERE winnerScope IS NULL`.execute(
    db,
  );
}
