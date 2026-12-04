import { Kysely } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("leagueSettings")
    .addColumn("winnerDeadline", "varchar", (col) =>
      col.notNull().defaultTo("start"),
    )
    .execute();
}
