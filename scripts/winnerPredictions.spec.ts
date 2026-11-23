import db from "../Modules/database";
import {
  calcHistoricalPredictionPoints,
  calcPredictionsPointsNow,
} from "./calcPoints";
import {
  aggregateScores,
  resolveWinner,
  winnerPredictionPoints,
} from "../Modules/winnerPredictions";
import { get_winner_predictions, winnerPickKey } from "../Modules/predictions";
import { describe } from "@jest/globals";
import { Selectable } from "kysely";
import { LeagueUsers, Points } from "../types/db";

// Phase 6 of the "generalize the engine beyond football" effort: scoring for
// the "winner" prediction type (single winner pick), for both the per-event
// and the overall winner scope. See Modules/winnerPredictions.ts.

const winnerUser: Selectable<LeagueUsers> = {
  user: 1,
  leagueID: 1,
  points: 0,
  money: 0,
  formation: "{}",
  fantasyPoints: 0,
  predictionPoints: 0,
  admin: 0,
  tutorial: 0,
};

describe("winnerPredictions pure helpers", () => {
  it("resolveWinner picks the highest score and ignores nulls", () => {
    expect(
      resolveWinner([
        { club: "A", teamScore: 100 },
        { club: "B", teamScore: 250 },
        { club: "C", teamScore: null },
      ]),
    ).toEqual(["B"]);
  });
  it("resolveWinner returns no winners when nobody has scored", () => {
    expect(
      resolveWinner([
        { club: "A", teamScore: null },
        { club: "B", teamScore: null },
      ]),
    ).toEqual([]);
  });
  it("resolveWinner includes every participant tied for the highest score", () => {
    expect(
      resolveWinner([
        { club: "B", teamScore: 10 },
        { club: "A", teamScore: 10 },
      ]),
    ).toEqual(["A", "B"]);
  });
  it("aggregateScores sums per participant across events", () => {
    const totals = aggregateScores([
      { club: "A", teamScore: 100 },
      { club: "A", teamScore: 120 },
      { club: "B", teamScore: 150 },
    ]);
    expect(resolveWinner(totals)).toEqual(["A"]);
  });
  it("winnerPredictionPoints awards only on an exact match", () => {
    expect(winnerPredictionPoints("A", ["A"], { predictWinner: 7 })).toBe(7);
    expect(winnerPredictionPoints("A", ["B"], { predictWinner: 7 })).toBe(0);
    expect(winnerPredictionPoints(null, ["A"], { predictWinner: 7 })).toBe(0);
    expect(winnerPredictionPoints("A", [], { predictWinner: 7 })).toBe(0);
  });
  it("awards points for any participant tied at the highest score", () => {
    const tiedWinners = resolveWinner([
      { club: "B", teamScore: 10 },
      { club: "A", teamScore: 10 },
      { club: "C", teamScore: 5 },
    ]);
    expect(winnerPredictionPoints("B", tiedWinners, { predictWinner: 7 })).toBe(
      7,
    );
  });
});

describe("calcPredictionsPointsNow winner (event scope)", () => {
  beforeEach(async () => {
    await db.deleteFrom("predictions").execute();
    await db.deleteFrom("clubs").execute();
    await db.deleteFrom("futureClubs").execute();
    await db.deleteFrom("futurePredictions").execute();
    await db.deleteFrom("leagueSettings").execute();
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID: 1,
        leagueName: "test",
        league: "win",
        predictionsEnabled: 1,
        predictionType: "winner",
        winnerScope: "event",
        predictWinner: 7,
      })
      .execute();
    await db
      .insertInto("clubs")
      .values([
        {
          club: "A",
          league: "win",
          gameStart: 0,
          gameEnd: 0,
          teamScore: 300,
        },
        {
          club: "B",
          league: "win",
          gameStart: 0,
          gameEnd: 0,
          teamScore: 200,
        },
      ])
      .execute();
  });
  it("awards predictWinner when the pick is the event winner", async () => {
    await db
      .insertInto("predictions")
      .values({ leagueID: 1, user: 1, club: "A", league: "win" })
      .execute();
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(7);
  });
  it("awards 0 for a wrong pick", async () => {
    await db
      .insertInto("predictions")
      .values({ leagueID: 1, user: 1, club: "B", league: "win" })
      .execute();
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(0);
  });
  it("awards points when the event winner is tied", async () => {
    await db
      .updateTable("clubs")
      .set({ teamScore: 300 })
      .where("club", "=", "B")
      .where("league", "=", "win")
      .execute();
    await db
      .insertInto("predictions")
      .values({ leagueID: 1, user: 1, club: "B", league: "win" })
      .execute();
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(7);
  });
  it("awards 0 with no pick", async () => {
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(0);
  });
  it("scores each current event against its own winner pick", async () => {
    await db.deleteFrom("clubs").execute();
    await db
      .insertInto("clubs")
      .values([
        {
          club: "A",
          league: "win",
          gameStart: 100,
          gameEnd: 110,
          teamScore: 300,
        },
        {
          club: "B",
          league: "win",
          gameStart: 100,
          gameEnd: 110,
          teamScore: 200,
        },
        {
          club: "C",
          league: "win",
          gameStart: 200,
          gameEnd: 210,
          teamScore: 150,
        },
        {
          club: "D",
          league: "win",
          gameStart: 200,
          gameEnd: 210,
          teamScore: 250,
        },
      ])
      .execute();
    await db
      .insertInto("predictions")
      .values([
        {
          leagueID: 1,
          user: 1,
          club: "A",
          league: "win",
          gameStart: 100,
        },
        {
          leagueID: 1,
          user: 1,
          club: "C",
          league: "win",
          gameStart: 200,
        },
      ])
      .execute();

    expect(await calcPredictionsPointsNow(winnerUser)).toBe(7);

    await db
      .updateTable("predictions")
      .set({ club: "D" })
      .where("user", "=", 1)
      .where("leagueID", "=", 1)
      .where("gameStart", "=", 200)
      .execute();
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(14);
  });
  it("returns independent current and future event picks", async () => {
    await db
      .insertInto("clubs")
      .values([
        {
          club: "C",
          league: "win",
          gameStart: 200,
          gameEnd: 210,
          teamScore: 250,
        },
      ])
      .execute();
    await db
      .insertInto("futureClubs")
      .values([
        { club: "E", league: "win", gameStart: 300 },
        { club: "F", league: "win", gameStart: 300 },
      ])
      .execute();
    await db
      .insertInto("predictions")
      .values({
        leagueID: 1,
        user: 1,
        club: "A",
        league: "win",
        gameStart: 0,
      })
      .execute();
    await db
      .insertInto("predictions")
      .values({
        leagueID: 1,
        user: 1,
        club: "C",
        league: "win",
        gameStart: 200,
      })
      .execute();
    await db
      .insertInto("futurePredictions")
      .values({
        leagueID: 1,
        user: 1,
        club: "F",
        league: "win",
        gameStart: 300,
      })
      .execute();

    const view = await get_winner_predictions(1, 1);
    expect(view.events.map((event) => [event.gameStart, event.pick])).toEqual([
      [0, "A"],
      [200, "C"],
      [300, "F"],
    ]);
  });
});

describe("calcPredictionsPointsNow winner (overall scope)", () => {
  beforeEach(async () => {
    await db.deleteFrom("clubs").execute();
    await db.deleteFrom("futureClubs").execute();
    await db.deleteFrom("historicalClubs").execute();
    await db
      .deleteFrom("data")
      .where("value1", "=", winnerPickKey(1, 1, "2026"))
      .execute();
    await db.deleteFrom("leagueSettings").execute();
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID: 1,
        leagueName: "test",
        league: "ov",
        predictionsEnabled: 1,
        predictionType: "winner",
        winnerScope: "overall",
        seasonID: "2026",
        predictWinner: 5,
      })
      .execute();
    // Cumulative: A = 100 + 100 = 200, B = 150. A wins overall.
    await db
      .insertInto("historicalClubs")
      .values([
        {
          club: "A",
          league: "ov",
          seasonID: "2026",
          gameStart: 0,
          time: 1,
          teamScore: 100,
        },
        {
          club: "A",
          league: "ov",
          seasonID: "2026",
          gameStart: 0,
          time: 2,
          teamScore: 100,
        },
        {
          club: "B",
          league: "ov",
          seasonID: "2026",
          gameStart: 0,
          time: 1,
          teamScore: 150,
        },
        {
          club: "B",
          league: "ov",
          seasonID: "2025",
          gameStart: 0,
          time: 3,
          teamScore: 10000,
        },
      ])
      .execute();
    await db
      .insertInto("data")
      .values({ value1: winnerPickKey(1, 1, "2026"), value2: "A" })
      .onConflict((oc) => oc.column("value1").doUpdateSet({ value2: "A" }))
      .execute();
  });
  it("awards the overall winner once the competition has concluded", async () => {
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(5);
  });
  it("reads only candidates and standings from the configured season", async () => {
    const view = await get_winner_predictions(1, 1);
    expect(view.pick).toBe("A");
    expect(view.actualWinner).toBe("A");
    expect(view.actualWinners).toEqual(["A"]);
    expect(view.candidates.find((candidate) => candidate.club === "B")).toEqual(
      {
        club: "B",
        name: null,
        teamScore: 150,
      },
    );
  });
  it("awards an overall pick when its participant is tied for first", async () => {
    await db
      .insertInto("historicalClubs")
      .values({
        club: "B",
        league: "ov",
        seasonID: "2026",
        gameStart: 0,
        time: 2,
        teamScore: 50,
      })
      .execute();
    await db
      .updateTable("data")
      .set({ value2: "B" })
      .where("value1", "=", winnerPickKey(1, 1, "2026"))
      .execute();
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(5);
    const view = await get_winner_predictions(1, 1);
    expect(view.actualWinners).toEqual(["A", "B"]);
  });
  it("awards 0 while an event is still pending", async () => {
    await db
      .insertInto("futureClubs")
      .values({
        club: "A",
        league: "ov",
        seasonID: "2026",
        gameStart: 9999999999,
      })
      .execute();
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(0);
  });
  it("does not score overall predictions without a declared season ID", async () => {
    await db
      .updateTable("leagueSettings")
      .set({ seasonID: null })
      .where("leagueID", "=", 1)
      .execute();
    expect(await calcPredictionsPointsNow(winnerUser)).toBe(0);
  });
  it("uses a separate stored pick for each season", () => {
    expect(winnerPickKey(1, 1, "2025")).not.toBe(winnerPickKey(1, 1, "2026"));
  });
});

describe("calcHistoricalPredictionPoints winner (overall scope)", () => {
  const firstMatchday: Selectable<Points> = {
    leagueID: 1,
    user: 1,
    points: 0,
    fantasyPoints: 0,
    predictionPoints: 0,
    time: 10,
    matchday: 1,
    money: 0,
  };
  const finalMatchday: Selectable<Points> = {
    ...firstMatchday,
    time: 20,
    matchday: 2,
  };
  beforeEach(async () => {
    await db.deleteFrom("historicalClubs").execute();
    await db.deleteFrom("clubs").execute();
    await db.deleteFrom("futureClubs").execute();
    await db
      .deleteFrom("data")
      .where("value1", "=", winnerPickKey(1, 1, "2026"))
      .execute();
    await db.deleteFrom("leagueSettings").execute();
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID: 1,
        leagueName: "test",
        league: "ov-history",
        predictionType: "winner",
        winnerScope: "overall",
        seasonID: "2026",
        predictWinner: 6,
      })
      .execute();
    await db
      .insertInto("historicalClubs")
      .values([
        {
          club: "A",
          league: "ov-history",
          seasonID: "2026",
          gameStart: 10,
          time: 10,
          teamScore: 100,
        },
        {
          club: "B",
          league: "ov-history",
          seasonID: "2026",
          gameStart: 10,
          time: 10,
          teamScore: 50,
        },
        {
          club: "A",
          league: "ov-history",
          seasonID: "2026",
          gameStart: 20,
          time: 20,
          teamScore: 100,
        },
        {
          club: "B",
          league: "ov-history",
          seasonID: "2026",
          gameStart: 20,
          time: 20,
          teamScore: 70,
        },
        {
          club: "B",
          league: "ov-history",
          seasonID: "2025",
          gameStart: 5,
          time: 5,
          teamScore: 10000,
        },
      ])
      .execute();
    await db
      .insertInto("data")
      .values({ value1: winnerPickKey(1, 1, "2026"), value2: "A" })
      .execute();
  });
  it("awards the overall pick only on that season's final event", async () => {
    expect(await calcHistoricalPredictionPoints(firstMatchday)).toBe(0);
    expect(await calcHistoricalPredictionPoints(finalMatchday)).toBe(6);
  });
  it("keeps a completed prior season scoreable after the plugin advances", async () => {
    await db
      .insertInto("futureClubs")
      .values({
        club: "C",
        league: "ov-history",
        seasonID: "2026",
        gameStart: 9999999999,
      })
      .execute();
    await db
      .updateTable("leagueSettings")
      .set({ seasonID: "2027" })
      .where("leagueID", "=", 1)
      .execute();
    expect(await calcHistoricalPredictionPoints(finalMatchday)).toBe(6);
  });
});

describe("calcHistoricalPredictionPoints winner (event scope)", () => {
  const matchday: Selectable<Points> = {
    leagueID: 1,
    user: 1,
    points: 0,
    fantasyPoints: 0,
    predictionPoints: 0,
    time: 1,
    matchday: 1,
    money: 0,
  };
  beforeEach(async () => {
    await db.deleteFrom("historicalPredictions").execute();
    await db.deleteFrom("historicalClubs").execute();
    await db.deleteFrom("leagueSettings").execute();
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID: 1,
        leagueName: "test",
        league: "win",
        predictionsEnabled: 1,
        predictionType: "winner",
        winnerScope: "event",
        predictWinner: 4,
      })
      .execute();
    await db
      .insertInto("historicalClubs")
      .values([
        { club: "A", league: "win", gameStart: 0, time: 1, teamScore: 50 },
        { club: "B", league: "win", gameStart: 0, time: 1, teamScore: 40 },
      ])
      .execute();
  });
  it("awards predictWinner when the archived pick matches the event winner", async () => {
    await db
      .insertInto("historicalPredictions")
      .values({ leagueID: 1, user: 1, matchday: 1, club: "A", league: "win" })
      .execute();
    expect(await calcHistoricalPredictionPoints(matchday)).toBe(4);
  });
  it("awards 0 for a wrong archived pick", async () => {
    await db
      .insertInto("historicalPredictions")
      .values({ leagueID: 1, user: 1, matchday: 1, club: "B", league: "win" })
      .execute();
    expect(await calcHistoricalPredictionPoints(matchday)).toBe(0);
  });
  it("sums historical winner picks independently across events", async () => {
    await db.deleteFrom("historicalClubs").execute();
    await db
      .insertInto("historicalClubs")
      .values([
        { club: "A", league: "win", gameStart: 100, time: 1, teamScore: 50 },
        { club: "B", league: "win", gameStart: 100, time: 1, teamScore: 40 },
        { club: "C", league: "win", gameStart: 200, time: 1, teamScore: 30 },
        { club: "D", league: "win", gameStart: 200, time: 1, teamScore: 60 },
      ])
      .execute();
    await db
      .insertInto("historicalPredictions")
      .values([
        {
          leagueID: 1,
          user: 1,
          matchday: 1,
          club: "A",
          league: "win",
          gameStart: 100,
        },
        {
          leagueID: 1,
          user: 1,
          matchday: 1,
          club: "D",
          league: "win",
          gameStart: 200,
        },
      ])
      .execute();
    expect(await calcHistoricalPredictionPoints(matchday)).toBe(8);
  });
});
