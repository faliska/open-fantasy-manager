import { sql } from "kysely";
import { predictions } from "#type/database";
import db from "#database";
import {
  isImplementedPredictionType,
  parsePredictionType,
  parseWinnerScope,
} from "#Modules/predictionTypes";
import { aggregateScores, resolveWinner } from "#Modules/winnerPredictions";
import { getSeasonStart } from "#Modules/winnerDeadline";

/**
 * The `data`-table key under which a user's single "overall" winner pick is
 * stored. The `data` table is used (instead of the per-matchday prediction
 * tables) so the pick survives matchday archiving.
 *
 * @param {number} leagueID - The league ID.
 * @param {number} user - The user ID.
 * @param {string} seasonID - The plugin's season key.
 * @return {string} The storage key.
 */
export function winnerPickKey(
  leagueID: number,
  user: number,
  seasonID: string,
): string {
  return `winnerPick${leagueID}_${user}_${encodeURIComponent(seasonID)}`;
}

/**
 * Retrieves score predictions for a given league and matchday.
 *
 * @param {number} user - The user ID.
 * @param {number} league - The league ID.
 * @param {(league: string) => Promise<void>} [checkUpdate] - The optional checkUpdate function located at #/scripts/checkUpdate. Doesn't like being imported in here.
 * @param {number} [matchday] - The optional matchday number. If set to -1 then the future will be grabbed.
 * @return {Promise<predictions[]>} An array of all the predictions that the user had
 */
export const get_predictions = async (
  user: number,
  league: number,
  checkUpdate?: (league: string) => Promise<void>,
  matchday?: number,
) => {
  const leagueSettings = await db
    .selectFrom("leagueSettings")
    .select(["league", "predictionType"])
    .where("leagueID", "=", league)
    .executeTakeFirst();
  const leagueType = leagueSettings ? leagueSettings.league : "";
  if (checkUpdate) checkUpdate(leagueType);
  // The home/away score queries below only make sense for the "score"
  // prediction type (see Modules/predictionTypes.ts). "winner" leagues use a
  // dedicated reader (get_winner_predictions), and unimplemented outcome
  // types have no storage/query yet, so both return no score predictions
  // here rather than run a query against the wrong shape.
  const predictionType = parsePredictionType(leagueSettings?.predictionType);
  if (
    !isImplementedPredictionType(predictionType) ||
    predictionType === "winner"
  ) {
    return [];
  }
  // Gets future predictions if matchday is -1
  if (matchday === -1) {
    return await sql<predictions[]>`SELECT 
        futureClubs.club as home_team,
        futureClubs.fullName as home_team_name,
        futureClubs.opponent as away_team, 
        opponent.fullName as away_team_name,
        futureClubs.gameStart as gameStart,
        99999999999 as gameEnd,
        futurePredictions.home AS home_prediction, 
        futurePredictions.away AS away_prediction 
      FROM 
        futureClubs 
        LEFT OUTER JOIN futurePredictions ON futurePredictions.club = futureClubs.club
        AND futurePredictions.league = ${leagueType} 
        AND futurePredictions.user = ${user}
        AND futurePredictions.leagueID = ${league}
        AND futurePredictions.gameStart = futureClubs.gameStart
        LEFT OUTER JOIN futureClubs AS opponent ON opponent.club = futureClubs.opponent
        AND opponent.league = futureClubs.league
        AND opponent.gameStart = futureClubs.gameStart
      WHERE 
        futureClubs.home = 1 
        AND futureClubs.league = ${leagueType}
      ORDER BY
        gameStart`
      .execute(db)
      .then((e) => e.rows);
  }
  if (matchday) {
    const time = await db
      .selectFrom("points")
      .select("time")
      .where("matchday", "=", matchday)
      .where("leagueID", "=", league)
      .executeTakeFirst()
      .then((e) => (e ? e.time : 0));
    return sql<predictions[]>`SELECT 
        historicalClubs.club as home_team,
        historicalClubs.fullName as home_team_name,
        historicalClubs.opponent as away_team, 
        opponent.fullName as away_team_name,
        historicalClubs.teamScore AS home_score, 
        historicalClubs.opponentScore AS away_score, 
        historicalClubs.gameStart as gameStart,
        0 as gameEnd,
        historicalPredictions.home AS home_prediction, 
        historicalPredictions.away AS away_prediction 
      FROM 
        historicalClubs 
        LEFT OUTER JOIN historicalPredictions ON historicalPredictions.club = historicalClubs.club 
        AND historicalPredictions.matchday = ${matchday}
        AND historicalPredictions.league = ${leagueType}
        AND historicalPredictions.user = ${user}
        AND historicalPredictions.leagueID = ${league}
        AND historicalPredictions.gameStart = historicalClubs.gameStart
        LEFT OUTER JOIN historicalClubs AS opponent ON opponent.club = historicalClubs.opponent
        AND opponent.league = historicalClubs.league
        AND opponent.time = historicalClubs.time
      WHERE 
        historicalClubs.home = 1 
        AND historicalClubs.league = ${leagueType}
        AND historicalClubs.time = ${time}
      ORDER BY
        gameStart`
      .execute(db)
      .then((e) => e.rows);
  }
  return sql<predictions[]>`SELECT 
      clubs.club as home_team,
      clubs.fullName as home_team_name,
      clubs.opponent as away_team, 
      opponent.fullName as away_team_name,
      clubs.teamScore AS home_score, 
      clubs.opponentScore AS away_score, 
      clubs.gameStart as gameStart,
      clubs.gameEnd as gameEnd,
      predictions.home AS home_prediction, 
      predictions.away AS away_prediction 
    FROM 
      clubs 
      LEFT OUTER JOIN predictions ON predictions.club = clubs.club
      AND predictions.league = ${leagueType}
      AND predictions.user = ${user}
      AND predictions.leagueID = ${league}
      AND predictions.gameStart = clubs.gameStart
      LEFT OUTER JOIN clubs AS opponent ON opponent.club = clubs.opponent
      AND opponent.league = clubs.league
    WHERE 
      clubs.home = 1 
      AND clubs.league = ${leagueType}
    ORDER BY
      gameStart`
    .execute(db)
    .then((e) => e.rows);
};

export interface WinnerCandidate {
  club: string;
  name: string | null;
  teamScore: number | null;
}

export interface WinnerPredictionView {
  candidates: WinnerCandidate[]; // The participants the user can pick from
  pick: string | null; // The participant the user currently picked
  actualWinner: string | null; // First current winner, retained for compatibility
  actualWinners: string[]; // All participants tied for the highest score
  winnerScope: "event" | "overall";
  events: WinnerEventPredictionView[];
  seasonStart: number | null;
}

export interface WinnerEventPredictionView {
  gameStart: number;
  candidates: WinnerCandidate[];
  pick: string | null;
  actualWinner: string | null;
  actualWinners: string[];
  future: boolean;
}

/**
 * Reads the "winner" prediction state for a user in a league: the pickable
 * participants (with their current scores), the user's current pick, and who
 * is currently winning. This is the read side of the single-winner-pick loop,
 * the winner-type counterpart to get_predictions (home/away scores).
 *
 * @param {number} user - The user ID.
 * @param {number} league - The league ID.
 * @return {Promise<WinnerPredictionView>} The winner prediction view.
 */
export const get_winner_predictions = async (
  user: number,
  league: number,
  matchday?: number,
): Promise<WinnerPredictionView> => {
  const leagueSettings = await db
    .selectFrom("leagueSettings")
    .select(["league", "predictionType", "winnerScope", "seasonID"])
    .where("leagueID", "=", league)
    .executeTakeFirst();
  const scope = parseWinnerScope(leagueSettings?.winnerScope);
  if (
    !leagueSettings ||
    parsePredictionType(leagueSettings.predictionType) !== "winner"
  ) {
    return {
      candidates: [],
      pick: null,
      actualWinner: null,
      actualWinners: [],
      winnerScope: scope,
      events: [],
      seasonStart: null,
    };
  }
  if (scope === "overall") {
    if (!leagueSettings.seasonID) {
      return {
        candidates: [],
        pick: null,
        actualWinner: null,
        actualWinners: [],
        winnerScope: scope,
        events: [],
        seasonStart: null,
      };
    }
    const [current, future, historical, stored] = await Promise.all([
      db
        .selectFrom("clubs")
        .select(["club", "fullName as name", "teamScore"])
        .where("league", "=", leagueSettings.league)
        .where("seasonID", "=", leagueSettings.seasonID)
        .execute(),
      db
        .selectFrom("futureClubs")
        .select(["club", "fullName as name"])
        .where("league", "=", leagueSettings.league)
        .where("seasonID", "=", leagueSettings.seasonID)
        .execute(),
      db
        .selectFrom("historicalClubs")
        .select(["club", "fullName as name", "teamScore"])
        .where("league", "=", leagueSettings.league)
        .where("seasonID", "=", leagueSettings.seasonID)
        .execute(),
      db
        .selectFrom("data")
        .select("value2")
        .where(
          "value1",
          "=",
          winnerPickKey(league, user, leagueSettings.seasonID),
        )
        .executeTakeFirst(),
    ]);
    const totals = aggregateScores([...historical, ...current]);
    const names = new Map<string, string | null>();
    for (const candidate of [...historical, ...current, ...future]) {
      if (!names.has(candidate.club) || candidate.name) {
        names.set(candidate.club, candidate.name);
      }
    }
    const eventCandidates = new Map<string, WinnerCandidate>(
      totals.map(({ club, teamScore }) => [
        club,
        { club, name: names.get(club) ?? null, teamScore },
      ]),
    );
    for (const candidate of future) {
      if (!eventCandidates.has(candidate.club)) {
        eventCandidates.set(candidate.club, { ...candidate, teamScore: null });
      }
    }
    const actualWinners = resolveWinner(totals);
    return {
      candidates: Array.from(eventCandidates.values()),
      pick: stored?.value2 ?? null,
      actualWinner: actualWinners[0] ?? null,
      actualWinners,
      winnerScope: scope,
      events: [],
      seasonStart: await getSeasonStart(
        leagueSettings.league,
        leagueSettings.seasonID,
      ),
    };
  }
  if (scope === "event") {
    if (matchday && matchday > 0) {
      const points = await db
        .selectFrom("points")
        .select("time")
        .where("leagueID", "=", league)
        .where("user", "=", user)
        .where("matchday", "=", matchday)
        .executeTakeFirst();
      const historical =
        points?.time !== null && points?.time !== undefined
          ? await db
              .selectFrom("historicalClubs")
              .select(["club", "fullName as name", "teamScore", "gameStart"])
              .where("league", "=", leagueSettings.league)
              .where("time", "=", points.time)
              .execute()
          : [];
      const picks = await db
        .selectFrom("historicalPredictions")
        .select(["club", "gameStart"])
        .where("leagueID", "=", league)
        .where("user", "=", user)
        .where("matchday", "=", matchday)
        .execute();
      const starts = Array.from(
        new Set(historical.map((row) => row.gameStart)),
      ).sort((a, b) => a - b);
      const events = starts.map((gameStart) => {
        const candidates = historical.filter(
          (row) => row.gameStart === gameStart,
        );
        const actualWinners = resolveWinner(candidates);
        return {
          gameStart,
          candidates,
          pick: picks.find((row) => row.gameStart === gameStart)?.club ?? null,
          actualWinners,
          actualWinner: actualWinners[0] ?? null,
          future: false,
        };
      });
      return {
        candidates: events[0]?.candidates ?? [],
        pick: events[0]?.pick ?? null,
        actualWinner: events[0]?.actualWinner ?? null,
        actualWinners: events[0]?.actualWinners ?? [],
        winnerScope: scope,
        events,
        seasonStart: null,
      };
    }
    const currentQuery = db
      .selectFrom("clubs")
      .select(["club", "fullName as name", "teamScore", "gameStart"])
      .where("league", "=", leagueSettings.league);
    const futureQuery = db
      .selectFrom("futureClubs")
      .select(["club", "fullName as name", "gameStart"])
      .where("league", "=", leagueSettings.league);
    const [current, future, currentPicks, futurePicks] = await Promise.all([
      leagueSettings.seasonID
        ? currentQuery.where("seasonID", "=", leagueSettings.seasonID).execute()
        : currentQuery.execute(),
      leagueSettings.seasonID
        ? futureQuery.where("seasonID", "=", leagueSettings.seasonID).execute()
        : futureQuery.execute(),
      db
        .selectFrom("predictions")
        .select(["club", "gameStart"])
        .where("user", "=", user)
        .where("leagueID", "=", league)
        .execute(),
      db
        .selectFrom("futurePredictions")
        .select(["club", "gameStart"])
        .where("user", "=", user)
        .where("leagueID", "=", league)
        .execute(),
    ]);
    const gameStarts = Array.from(
      new Set([
        ...current.map((candidate) => candidate.gameStart),
        ...future.map((candidate) => candidate.gameStart),
      ]),
    ).sort((a, b) => a - b);
    const events = gameStarts.map((gameStart) => {
      const eventCandidates = new Map<string, WinnerCandidate>();
      for (const candidate of [
        ...current.filter((entry) => entry.gameStart === gameStart),
        ...future
          .filter((entry) => entry.gameStart === gameStart)
          .map((entry) => ({ ...entry, teamScore: null })),
      ]) {
        if (!eventCandidates.has(candidate.club)) {
          eventCandidates.set(candidate.club, candidate);
        }
      }
      const candidates = Array.from(eventCandidates.values());
      const pick =
        currentPicks.find((entry) => entry.gameStart === gameStart)?.club ??
        futurePicks.find((entry) => entry.gameStart === gameStart)?.club ??
        null;
      const actualWinners = resolveWinner(
        current
          .filter((entry) => entry.gameStart === gameStart)
          .map(({ club, teamScore }) => ({ club, teamScore })),
      );
      return {
        gameStart,
        candidates,
        pick,
        actualWinner: actualWinners[0] ?? null,
        actualWinners,
        future: !current.some((entry) => entry.gameStart === gameStart),
      };
    });
    const firstEvent = events[0];
    return {
      candidates: firstEvent?.candidates ?? [],
      pick: firstEvent?.pick ?? null,
      actualWinner: firstEvent?.actualWinner ?? null,
      actualWinners: firstEvent?.actualWinners ?? [],
      winnerScope: scope,
      events,
      seasonStart: null,
    };
  }
  return {
    candidates: [],
    pick: null,
    actualWinner: null,
    actualWinners: [],
    winnerScope: scope,
    events: [],
    seasonStart: null,
  };
};
