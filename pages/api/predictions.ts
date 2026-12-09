import { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth/[...nextauth]";
import db from "../../Modules/database";
import {
  isImplementedPredictionType,
  parsePredictionType,
  parseWinnerScope,
} from "../../Modules/predictionTypes";
import { winnerPickKey } from "../../Modules/predictions";
import { getSeasonStart, winnerPickIsOpen } from "../../Modules/winnerDeadline";
import { saveRankingPrediction } from "../../Modules/saveRankingPrediction";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const body: {
    home_team: string;
    away_team: string;
    league: number;
    home: number;
    away: number;
    gameStart: number;
    club?: string;
    ranking?: unknown;
  } = req.body;
  if (req.method !== "POST") {
    res.status(405).end(`Method ${req.method} Not Allowed`);
    return;
  }
  const user = await getServerSession(req, res, authOptions);
  if (!user) {
    res.status(401).end("Not logged in");
    return;
  }
  const id = user.user.id;
  if (
    (await db
      .selectFrom("leagueUsers")
      .selectAll()
      .where("user", "=", id)
      .where("leagueID", "=", body.league)
      .executeTakeFirst()) === undefined
  ) {
    res.status(403).end("You are not in this league. ");
    return;
  }
  const leagueSettings = await db
    .selectFrom("leagueSettings")
    .selectAll()
    .where("leagueID", "=", body.league)
    .where("predictionsEnabled", "=", 1)
    .executeTakeFirst();
  if (leagueSettings === undefined) {
    res.status(403).end("This league does not have predictions enabled. ");
    return;
  }
  // The home/away score submission logic below only applies to the "score"
  // prediction type. "winner" leagues save a single winner pick instead (see
  // saveWinnerPick); unimplemented outcome types are rejected.
  const predictionType = parsePredictionType(leagueSettings.predictionType);
  if (predictionType === "ranking") {
    const result = await saveRankingPrediction(
      body.league,
      id,
      body.ranking,
      body.gameStart,
    );
    res.status(result.status).end(result.message);
    return;
  }
  if (!isImplementedPredictionType(predictionType)) {
    res
      .status(400)
      .end("This league's prediction type does not support this yet. ");
    return;
  }
  const leagueType = leagueSettings.league;
  if (predictionType === "winner") {
    if (leagueSettings.archived) {
      res.status(403).end("This league is archived");
      return;
    }
    await saveWinnerPick(
      res,
      id,
      body.league,
      leagueType,
      body.club ?? body.home_team,
      body.gameStart,
      parseWinnerScope(leagueSettings.winnerScope),
      leagueSettings.seasonID,
      leagueSettings.winnerDeadline,
    );
    return;
  }
  const data = {
    leagueID: body.league,
    user: id,
    club: body.home_team,
    league: leagueType,
    gameStart: body.gameStart,
    home: body.home,
    away: body.away,
  };
  // Checks if the game doesn't exist in current games
  if (
    (await db
      .selectFrom("clubs")
      .selectAll()
      .where("club", "=", body.home_team)
      .where("league", "=", leagueType)
      .where("gameStart", "=", body.gameStart)
      .where("gameStart", ">", Date.now() / 1000)
      .where("opponent", "=", body.away_team)
      .executeTakeFirst()) === undefined
  ) {
    // Check if this is a valid future game
    if (
      (await db
        .selectFrom("futureClubs")
        .select("club")
        .where("club", "=", body.home_team)
        .where("league", "=", leagueType)
        .where("gameStart", "=", body.gameStart)
        .where("opponent", "=", body.away_team)
        .executeTakeFirst()) === undefined
    ) {
      res.status(400).end("Invalid match");
      return;
    }
    await db
      .insertInto("futurePredictions")
      .values({ ...data, gameStart: body.gameStart })
      .onConflict((e) =>
        e.doUpdateSet({
          home: data.home,
          away: data.away,
        }),
      )
      .execute();
    console.log(
      `User ${id} predicted for match ${body.home_team}-${body.away_team} in future time ${body.gameStart} the score of ${body.home}-${body.away} in league ${body.league}`,
    );
    res.status(200).end("Saved");
    return;
  }
  await db
    .insertInto("predictions")
    .values(data)
    .onConflict((e) => e.doUpdateSet({ home: data.home, away: data.away }))
    .execute();
  console.log(
    `User ${id} predicted for match ${body.home_team}-${body.away_team} the score of ${body.home}-${body.away} in league ${body.league}`,
  );
  res.status(200).end("Saved");
}

/**
 * Saves a user's single "winner" prediction (the winner-type counterpart of
 * the home/away score save above). A winner pick is a single participant
 * reference, so it is stored in the `club` column of the prediction tables
 * (home/away left null) for the "event" scope, or in the `data` table for the
 * "overall" scope so it survives matchday archiving. Exactly one pick is kept
 * per user (per event for "event" scope, per competition for "overall").
 *
 * @param {NextApiResponse} res - The response.
 * @param {number} userId - The user ID.
 * @param {number} league - The league ID.
 * @param {string} leagueType - The league type.
 * @param {string | undefined} pick - The picked participant.
 * @param {number | undefined} gameStart - The event start.
 * @param {"event" | "overall"} scope - The league's winner scope.
 */
async function saveWinnerPick(
  res: NextApiResponse,
  userId: number,
  league: number,
  leagueType: string,
  pick: string | undefined,
  gameStart: number | undefined,
  scope: "event" | "overall",
  seasonID: string | null,
  deadline: string,
) {
  if (typeof pick !== "string" || !pick) {
    res.status(400).end("Missing winner pick");
    return;
  }
  if (
    scope === "event" &&
    (typeof gameStart !== "number" || !Number.isFinite(gameStart))
  ) {
    res.status(400).end("Missing event start");
    return;
  }
  const overallSeasonID = seasonID ?? "";
  if (scope === "overall" && !overallSeasonID) {
    res.status(400).end("This league's plugin has not declared a season ID");
    return;
  }
  const start =
    scope === "overall"
      ? await getSeasonStart(leagueType, overallSeasonID)
      : (gameStart ?? null);
  if (!winnerPickIsOpen(deadline, start, Date.now() / 1000)) {
    res.status(403).end("Winner prediction is locked");
    return;
  }
  const eventStart = gameStart ?? 0;
  const currentParticipantQuery = db
    .selectFrom("clubs")
    .select("club")
    .where("club", "=", pick)
    .where("league", "=", leagueType);
  const isAnyCurrentParticipant =
    (await (seasonID
      ? currentParticipantQuery
          .where("seasonID", "=", seasonID)
          .executeTakeFirst()
      : currentParticipantQuery.executeTakeFirst())) !== undefined;
  const currentEventParticipantQuery = db
    .selectFrom("clubs")
    .select("club")
    .where("club", "=", pick)
    .where("league", "=", leagueType)
    .where("gameStart", "=", eventStart);
  const isCurrentEventParticipant =
    gameStart !== undefined &&
    (await (seasonID
      ? currentEventParticipantQuery
          .where("seasonID", "=", seasonID)
          .executeTakeFirst()
      : currentEventParticipantQuery.executeTakeFirst())) !== undefined;
  const futureParticipantQuery = db
    .selectFrom("futureClubs")
    .select("club")
    .where("club", "=", pick)
    .where("league", "=", leagueType)
    .where("gameStart", "=", eventStart);
  const isFutureParticipant =
    gameStart !== undefined &&
    (await (seasonID
      ? futureParticipantQuery
          .where("seasonID", "=", seasonID)
          .executeTakeFirst()
      : futureParticipantQuery.executeTakeFirst())) !== undefined;

  if (scope === "overall") {
    // A single overall pick may be any participant of the competition.
    const isAnyParticipant =
      isAnyCurrentParticipant ||
      (await db
        .selectFrom("futureClubs")
        .select("club")
        .where("club", "=", pick)
        .where("league", "=", leagueType)
        .where("seasonID", "=", overallSeasonID)
        .executeTakeFirst()) !== undefined ||
      (await db
        .selectFrom("historicalClubs")
        .select("club")
        .where("club", "=", pick)
        .where("league", "=", leagueType)
        .where("seasonID", "=", overallSeasonID)
        .executeTakeFirst()) !== undefined;
    if (!isAnyParticipant) {
      res.status(400).end("Invalid participant");
      return;
    }
    await db
      .insertInto("data")
      .values({
        value1: winnerPickKey(league, userId, overallSeasonID),
        value2: pick,
      })
      .onConflict((oc) => oc.column("value1").doUpdateSet({ value2: pick }))
      .execute();
    console.log(
      `User ${userId} picked overall winner ${pick} in league ${league}`,
    );
    res.status(200).end("Saved");
    return;
  }

  if (!isFutureParticipant && !isCurrentEventParticipant) {
    res.status(400).end("Invalid participant");
    return;
  }
  // A participant can move from future to current while another candidate
  // for the same event remains future, so replace picks in both tables.
  await db.transaction().execute(async (trx) => {
    await trx
      .deleteFrom("futurePredictions")
      .where("user", "=", userId)
      .where("leagueID", "=", league)
      .where("gameStart", "=", eventStart)
      .execute();
    await trx
      .deleteFrom("predictions")
      .where("user", "=", userId)
      .where("leagueID", "=", league)
      .where("gameStart", "=", eventStart)
      .execute();
    await trx
      .insertInto(isFutureParticipant ? "futurePredictions" : "predictions")
      .values({
        leagueID: league,
        user: userId,
        club: pick,
        league: leagueType,
        gameStart: eventStart,
      })
      .execute();
  });
  console.log(`User ${userId} picked event winner ${pick} in league ${league}`);
  res.status(200).end("Saved");
}
