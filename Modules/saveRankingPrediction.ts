import db from "./database";
import { winnerPickIsOpen } from "./winnerDeadline";

class InvalidRanking extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    Object.setPrototypeOf(this, InvalidRanking.prototype);
  }
}

export async function saveRankingPrediction(
  leagueID: number,
  user: number,
  picks: unknown,
  gameStart: unknown,
): Promise<{ status: number; message: string }> {
  try {
    await db.transaction().execute(async (trx) => {
      const settings = await trx
        .selectFrom("leagueSettings")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .where("predictionType", "=", "ranking")
        .where("predictionsEnabled", "=", 1)
        .where("archived", "=", 0)
        .executeTakeFirst();
      const member = await trx
        .selectFrom("leagueUsers")
        .select("user")
        .where("leagueID", "=", leagueID)
        .where("user", "=", user)
        .executeTakeFirst();
      if (!settings || !member) throw new InvalidRanking(403, "Invalid league");
      if (
        !Array.isArray(picks) ||
        picks.length !== settings.rankingSize ||
        !picks.every((pick) => typeof pick === "string" && pick.length > 0) ||
        new Set(picks).size !== picks.length
      ) {
        throw new InvalidRanking(400, "Invalid ranking");
      }
      const overall = settings.rankingScope === "overall";
      const seasonID = settings.seasonID ?? "";
      if (overall && !seasonID) {
        throw new InvalidRanking(
          400,
          "This league's plugin has not declared a season ID",
        );
      }
      if (
        !overall &&
        (typeof gameStart !== "number" || !Number.isFinite(gameStart))
      ) {
        throw new InvalidRanking(400, "Missing event start");
      }
      const eventStart = overall ? 0 : (gameStart as number);
      const rows = await Promise.all(
        (["clubs", "futureClubs", "historicalClubs"] as const).map((table) => {
          let query = trx
            .selectFrom(table)
            .select(["club", "gameStart"])
            .where("league", "=", settings.league)
            .where("seasonID", seasonID ? "=" : "is", seasonID || null);
          if (!overall) query = query.where("gameStart", "=", eventStart);
          if (!overall && table === "historicalClubs") {
            return Promise.resolve([]);
          }
          return query.execute();
        }),
      );
      const candidates = new Set(rows.flat().map((row) => row.club));
      if (!picks.every((pick) => candidates.has(pick))) {
        throw new InvalidRanking(400, "Invalid participant");
      }
      const starts = rows.flat().map((row) => row.gameStart);
      const start = overall
        ? starts.length
          ? starts.reduce((minimum, value) => Math.min(minimum, value))
          : null
        : eventStart;
      if (
        !winnerPickIsOpen(settings.winnerDeadline, start, Date.now() / 1000)
      ) {
        throw new InvalidRanking(403, "Ranking prediction is locked");
      }
      await trx
        .updateTable("leagueSettings")
        .set({ rankingLocked: 1 })
        .where("leagueID", "=", leagueID)
        .execute();
      await trx
        .insertInto("rankingPredictions")
        .values({
          leagueID,
          user,
          scope: overall ? "overall" : "event",
          seasonID,
          gameStart: eventStart,
          outcome: JSON.stringify(picks),
        })
        .onConflict((conflict) =>
          conflict
            .columns(["leagueID", "user", "scope", "seasonID", "gameStart"])
            .doUpdateSet({ outcome: JSON.stringify(picks) }),
        )
        .execute();
    });
    return { status: 200, message: "Saved" };
  } catch (error) {
    if (error instanceof InvalidRanking) {
      return { status: error.status, message: error.message };
    }
    throw error;
  }
}
