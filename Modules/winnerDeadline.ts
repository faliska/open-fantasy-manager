import db from "#database";

export async function getSeasonStart(
  league: string,
  seasonID: string,
): Promise<number | null> {
  const starts = await Promise.all(
    (["clubs", "futureClubs", "historicalClubs"] as const).map((table) =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.min("gameStart").as("start"))
        .where("league", "=", league)
        .where("seasonID", "=", seasonID)
        .executeTakeFirst(),
    ),
  );
  const values = starts
    .map((row) => row?.start)
    .filter((value): value is number => value !== null && value !== undefined);
  return values.length ? Math.min(...values) : null;
}

export function winnerPickIsOpen(
  policy: string,
  start: number | null,
  now: number,
): boolean {
  return policy === "unlimited" || (start !== null && now < start);
}
