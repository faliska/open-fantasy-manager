import db from "./database";
import { getSeasonStart } from "./winnerDeadline";
import { aggregateScores } from "./winnerPredictions";
import { parseRankingPick } from "./rankingPredictions";
import type { WinnerCandidate } from "./predictions";

export interface RankingEventView {
  seasonID: string;
  gameStart: number;
  future: boolean;
  candidates: WinnerCandidate[];
  picks: string[];
}

export interface RankingPredictionView {
  scope: "event" | "overall";
  seasonID: string | null;
  seasonStart: number | null;
  size: number;
  events: RankingEventView[];
}

export async function getRankingPredictions(
  user: number,
  leagueID: number,
  matchday = 0,
): Promise<RankingPredictionView | null> {
  const settings = await db
    .selectFrom("leagueSettings")
    .selectAll()
    .where("leagueID", "=", leagueID)
    .where("predictionType", "=", "ranking")
    .executeTakeFirst();
  if (!settings) return null;
  const scope = settings.rankingScope === "overall" ? "overall" : "event";
  const seasonID = settings.seasonID;
  const empty: RankingPredictionView = {
    scope,
    seasonID,
    seasonStart: null,
    size: settings.rankingSize,
    events: [],
  };
  if (scope === "overall" && !seasonID) return empty;
  const picks = await db
    .selectFrom("rankingPredictions")
    .select(["seasonID", "scope", "gameStart", "outcome"])
    .where("leagueID", "=", leagueID)
    .where("user", "=", user)
    .where("scope", "=", scope)
    .execute();
  const time =
    matchday > 0
      ? (
          await db
            .selectFrom("points")
            .select("time")
            .where("leagueID", "=", leagueID)
            .where("user", "=", user)
            .where("matchday", "=", matchday)
            .executeTakeFirst()
        )?.time
      : undefined;
  const historicalQuery = db
    .selectFrom("historicalClubs")
    .select(["club", "fullName as name", "teamScore", "gameStart", "seasonID"])
    .where("league", "=", settings.league);
  const historical =
    scope === "overall"
      ? await historicalQuery.where("seasonID", "=", seasonID).execute()
      : matchday > 0 && time !== undefined && time !== null
        ? await historicalQuery.where("time", "=", time).execute()
        : [];
  const currentQuery = db
    .selectFrom("clubs")
    .select(["club", "fullName as name", "teamScore", "gameStart", "seasonID"])
    .where("league", "=", settings.league)
    .where("seasonID", seasonID ? "=" : "is", seasonID);
  const futureQuery = db
    .selectFrom("futureClubs")
    .select(["club", "fullName as name", "gameStart", "seasonID"])
    .where("league", "=", settings.league)
    .where("seasonID", seasonID ? "=" : "is", seasonID);
  const current =
    scope === "overall" || matchday === 0 ? await currentQuery.execute() : [];
  const future =
    scope === "overall" || matchday <= 0
      ? (await futureQuery.execute()).map((row) => ({
          ...row,
          teamScore: null,
        }))
      : [];
  if (scope === "overall") {
    const names = new Map<string, string | null>();
    for (const row of [...historical, ...current, ...future]) {
      if (!names.has(row.club) || row.name) names.set(row.club, row.name);
    }
    const archived = new Set(
      historical.map((row) => JSON.stringify([row.club, row.gameStart])),
    );
    const unarchived = current.filter(
      (row) => !archived.has(JSON.stringify([row.club, row.gameStart])),
    );
    const scores = new Map(
      aggregateScores([...historical, ...unarchived]).map((row) => [
        row.club,
        row.teamScore,
      ]),
    );
    return {
      ...empty,
      seasonStart: await getSeasonStart(settings.league, seasonID!),
      events: [
        {
          seasonID: seasonID!,
          gameStart: 0,
          future: false,
          candidates: Array.from(names, ([club, name]) => ({
            club,
            name,
            teamScore: scores.get(club) ?? null,
          })),
          picks: parseRankingPick(
            picks.find((row) => row.seasonID === seasonID)?.outcome ?? "",
          ),
        },
      ],
    };
  }
  const rows = matchday > 0 ? historical : [...current, ...future];
  const groups = new Map<string, RankingEventView>();
  for (const row of rows) {
    const key = JSON.stringify([row.seasonID ?? "", row.gameStart]);
    let group = groups.get(key);
    if (!group) {
      group = {
        seasonID: row.seasonID ?? "",
        gameStart: row.gameStart,
        future: !current.some((entry) => entry.gameStart === row.gameStart),
        candidates: [],
        picks: parseRankingPick(
          picks.find(
            (pick) =>
              pick.seasonID === (row.seasonID ?? "") &&
              pick.gameStart === row.gameStart,
          )?.outcome ?? "",
        ),
      };
      groups.set(key, group);
    }
    if (!group.candidates.some((candidate) => candidate.club === row.club)) {
      group.candidates.push({
        club: row.club,
        name: row.name,
        teamScore: row.teamScore,
      });
    }
  }
  return {
    ...empty,
    events: Array.from(groups.values()).sort(
      (a, b) => a.gameStart - b.gameStart,
    ),
  };
}
