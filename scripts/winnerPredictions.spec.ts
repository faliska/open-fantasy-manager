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
import { getSeasonStart, winnerPickIsOpen } from "../Modules/winnerDeadline";
import predictionHandler from "../pages/api/predictions";
import leagueHandler from "../pages/api/league/[league]/index";
import { getServerSession } from "next-auth";
import { NextApiRequest, NextApiResponse } from "next";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import WinnerPrediction from "../components/WinnerPrediction";
import PredictionOutcomes from "../components/PredictionOutcomes";
import type { PredictionOutcome } from "../components/PredictionOutcomes";
import { TranslateContext } from "../Modules/context";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("../pages/api/auth/[...nextauth]", () => ({ authOptions: {} }));
jest.mock("../Modules/delete", () => ({ leaveLeague: jest.fn() }));
jest.mock("../Modules/archive", () => ({ archive_league: jest.fn() }));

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

describe("prediction outcome rendering", () => {
  function render(
    outcome: PredictionOutcome,
    currentMatchday = 0,
    readOnly = false,
  ) {
    return renderToStaticMarkup(
      React.createElement(
        TranslateContext.Provider,
        { value: (text: string) => text },
        React.createElement(PredictionOutcomes, {
          league: 1,
          user: 1,
          readOnly,
          currentMatchday,
          outcome,
        }),
      ),
    );
  }

  it("renders score inputs without a winner selector", () => {
    const markup = render({
      type: "score",
      games: [
        {
          home_team: "A",
          home_team_name: null,
          away_team: "B",
          away_team_name: null,
          home_score: null,
          away_score: null,
          home_prediction: null,
          away_prediction: null,
          gameStart: 4102444800,
          gameEnd: 4102448400,
        },
      ],
      points: { predictWinner: 1, predictDifference: 2, predictExact: 3 },
    });
    expect(markup).toContain("Home Prediction");
    expect(markup).toContain("Away Prediction");
    expect(markup).not.toContain("Winner pick");
  });
  it("keeps score predictions read-only for other users", () => {
    const markup = render(
      {
        type: "score",
        games: [
          {
            home_team: "A",
            home_team_name: null,
            away_team: "B",
            away_team_name: null,
            home_score: null,
            away_score: null,
            home_prediction: 1,
            away_prediction: 2,
            gameStart: 4102444800,
            gameEnd: 4102448400,
          },
        ],
        points: { predictWinner: 1, predictDifference: 2, predictExact: 3 },
      },
      0,
      true,
    );
    expect(markup).toContain("1 - 2");
    expect(markup).not.toContain("Home Prediction");
    expect(markup).not.toContain("Away Prediction");
  });

  it("renders winner events for the selected page and keeps history read-only", () => {
    const outcome: PredictionOutcome = {
      type: "winner",
      seasonID: "2026",
      deadline: "unlimited",
      view: {
        winnerScope: "event",
        seasonStart: null,
        candidates: [],
        pick: null,
        actualWinner: null,
        actualWinners: [],
        events: [
          {
            gameStart: 100,
            future: false,
            candidates: [{ club: "A", name: "Alpha", teamScore: null }],
            pick: "A",
            actualWinner: null,
            actualWinners: [],
          },
          {
            gameStart: 200,
            future: true,
            candidates: [{ club: "B", name: "Beta", teamScore: null }],
            pick: "B",
            actualWinner: null,
            actualWinners: [],
          },
        ],
      },
    };
    const current = render(outcome);
    expect(current).toContain("Alpha");
    expect(current).not.toContain("Beta");
    expect(current).toContain('role="combobox"');
    const future = render(outcome, -1);
    expect(future).toContain("Beta");
    expect(future).not.toContain("Alpha");
    const history = render(outcome, 1);
    expect(history).not.toContain('role="combobox"');
  });

  it("does not render a score or winner input for ranking", () => {
    const markup = render({ type: "ranking" });
    expect(markup).toContain("does not support this yet");
    expect(markup).not.toContain("Home Prediction");
    expect(markup).not.toContain("Winner pick");
  });
  it("renders the overall winner pick and reports a missing season", () => {
    const outcome: PredictionOutcome = {
      type: "winner",
      seasonID: "2026",
      deadline: "unlimited",
      view: {
        winnerScope: "overall",
        seasonStart: 100,
        candidates: [{ club: "A", name: "Alpha", teamScore: null }],
        pick: "A",
        actualWinner: null,
        actualWinners: [],
        events: [],
      },
    };
    expect(render(outcome)).toContain("Alpha");
    expect(render(outcome)).toContain('role="combobox"');
    expect(render({ ...outcome, seasonID: null })).toContain(
      "has not declared a season ID",
    );
  });
});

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
  it("reads archived event candidates, pick, and tied winners", async () => {
    await db.deleteFrom("points").where("leagueID", "=", 1).execute();
    await db.insertInto("points").values(matchday).execute();
    await db
      .updateTable("historicalClubs")
      .set({ teamScore: 50 })
      .where("league", "=", "win")
      .where("club", "=", "B")
      .execute();
    await db
      .insertInto("historicalPredictions")
      .values({ leagueID: 1, user: 1, matchday: 1, club: "B", league: "win" })
      .execute();
    const view = await get_winner_predictions(1, 1, 1);
    expect(view.events).toHaveLength(1);
    expect(view.events[0].pick).toBe("B");
    expect(view.events[0].actualWinners).toEqual(["A", "B"]);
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
describe("winner prediction deadline", () => {
  const leagueID = 901;
  const league = "deadline-test";
  const now = 1800000000;

  async function submit(club: string, gameStart?: number) {
    const req = {
      method: "POST",
      body: { league: leagueID, club, gameStart },
    } as NextApiRequest;
    const response = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await predictionHandler(req, response as unknown as NextApiResponse);
    return response;
  }

  beforeEach(async () => {
    jest.spyOn(Date, "now").mockReturnValue(now * 1000);
    jest.mocked(getServerSession).mockResolvedValue({
      user: { id: 901 },
    } as never);
    await db
      .deleteFrom("predictions")
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .deleteFrom("futurePredictions")
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .deleteFrom("leagueUsers")
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .deleteFrom("leagueSettings")
      .where("leagueID", "=", leagueID)
      .execute();
    await db.deleteFrom("clubs").where("league", "=", league).execute();
    await db.deleteFrom("futureClubs").where("league", "=", league).execute();
    await db
      .deleteFrom("historicalClubs")
      .where("league", "=", league)
      .execute();
    await db
      .deleteFrom("data")
      .where("value1", "=", winnerPickKey(leagueID, 901, "2026"))
      .execute();
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID,
        leagueName: "Deadline",
        league,
        predictionType: "winner",
        winnerScope: "event",
        seasonID: "2026",
        predictionsEnabled: 1,
      })
      .execute();
    await db
      .insertInto("leagueUsers")
      .values({
        leagueID,
        user: 901,
        money: 0,
      })
      .execute();
    await db
      .insertInto("clubs")
      .values([
        {
          club: "A",
          league,
          seasonID: "2026",
          gameStart: now - 1,
          gameEnd: now + 100,
        },
        {
          club: "B",
          league,
          seasonID: "2026",
          gameStart: now + 100,
          gameEnd: now + 200,
        },
      ])
      .execute();
    await db
      .insertInto("futureClubs")
      .values({
        club: "C",
        league,
        seasonID: "2026",
        gameStart: now + 300,
      })
      .execute();
  });

  afterEach(() => jest.restoreAllMocks());

  it("locks at the start and fails closed if no start is known", () => {
    expect(winnerPickIsOpen("start", now, now)).toBe(false);
    expect(winnerPickIsOpen("start", null, now)).toBe(false);
    expect(winnerPickIsOpen("unlimited", null, now)).toBe(true);
  });
  it("enforces event deadlines for current and future picks", async () => {
    expect((await submit("A", now - 1)).status).toHaveBeenCalledWith(403);
    expect((await submit("B", now + 100)).status).toHaveBeenCalledWith(200);
    expect((await submit("C", now + 300)).status).toHaveBeenCalledWith(200);
    expect((await submit("C", now - 1)).status).toHaveBeenCalledWith(403);
    await db
      .updateTable("leagueSettings")
      .set({ winnerDeadline: "unlimited" })
      .where("leagueID", "=", leagueID)
      .execute();
    expect((await submit("A", now - 1)).status).toHaveBeenCalledWith(200);
  });
  it("replaces a current pick with a future participant for the same event", async () => {
    await db
      .insertInto("futureClubs")
      .values({
        club: "D",
        league,
        seasonID: "2026",
        gameStart: now + 100,
      })
      .execute();
    expect((await submit("B", now + 100)).status).toHaveBeenCalledWith(200);
    expect((await submit("D", now + 100)).status).toHaveBeenCalledWith(200);
    const view = await get_winner_predictions(901, leagueID);
    expect(
      view.events.find((event) => event.gameStart === now + 100)?.pick,
    ).toBe("D");
    expect(
      await db
        .selectFrom("predictions")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .execute(),
    ).toHaveLength(0);
  });
  it("only lets an admin set a valid deadline and preserves it when omitted", async () => {
    const settings = {
      leagueName: "Deadline",
      startMoney: 1000000,
      transfers: 1,
      duplicatePlayers: 1,
      starredPercentage: 100,
      predictWinner: 1,
      predictDifference: 1,
      predictExact: 1,
      winnerDeadline: "unlimited",
    };
    async function saveSettings(payload: object) {
      const req = {
        method: "POST",
        query: { league: String(leagueID) },
        body: { settings: payload },
      } as unknown as NextApiRequest;
      const res = {
        status: jest.fn().mockReturnThis(),
        end: jest.fn().mockReturnThis(),
      };
      await leagueHandler(req, res as unknown as NextApiResponse);
      return res;
    }
    expect((await saveSettings(settings)).status).toHaveBeenCalledWith(401);
    await db
      .updateTable("leagueUsers")
      .set({ admin: 1 })
      .where("leagueID", "=", leagueID)
      .where("user", "=", 901)
      .execute();
    expect(
      (await saveSettings({ ...settings, winnerDeadline: "bad" })).status,
    ).toHaveBeenCalledWith(400);
    expect((await saveSettings(settings)).status).toHaveBeenCalledWith(200);
    expect(
      (await saveSettings({ ...settings, winnerDeadline: undefined })).status,
    ).toHaveBeenCalledWith(200);
    const saved = await db
      .selectFrom("leagueSettings")
      .select("winnerDeadline")
      .where("leagueID", "=", leagueID)
      .executeTakeFirst();
    expect(saved?.winnerDeadline).toBe("unlimited");
  });
  it("uses the first event of the current season for overall picks", async () => {
    await db
      .updateTable("leagueSettings")
      .set({ winnerScope: "overall" })
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .insertInto("historicalClubs")
      .values([
        { club: "A", league, seasonID: "2025", gameStart: 1, time: 1 },
        { club: "A", league, seasonID: "2026", gameStart: now - 500, time: 2 },
      ])
      .execute();
    expect(await getSeasonStart(league, "2026")).toBe(now - 500);
    expect((await submit("B")).status).toHaveBeenCalledWith(403);
    await db
      .updateTable("leagueSettings")
      .set({ winnerDeadline: "unlimited" })
      .where("leagueID", "=", leagueID)
      .execute();
    expect((await submit("B")).status).toHaveBeenCalledWith(200);
    expect(
      (
        await db
          .selectFrom("data")
          .select("value2")
          .where("value1", "=", winnerPickKey(leagueID, 901, "2026"))
          .executeTakeFirst()
      )?.value2,
    ).toBe("B");
    await db
      .updateTable("leagueSettings")
      .set({ archived: 1 })
      .where("leagueID", "=", leagueID)
      .execute();
    expect((await submit("B")).status).toHaveBeenCalledWith(403);
  });
  it("allows a valid overall pick before the season starts and rejects outsiders", async () => {
    await db
      .updateTable("leagueSettings")
      .set({ winnerScope: "overall" })
      .where("leagueID", "=", leagueID)
      .execute();
    jest.spyOn(Date, "now").mockReturnValue((now - 1000) * 1000);
    expect((await submit("B")).status).toHaveBeenCalledWith(200);
    expect((await submit("unknown")).status).toHaveBeenCalledWith(400);
    await db
      .deleteFrom("leagueUsers")
      .where("leagueID", "=", leagueID)
      .execute();
    expect((await submit("B")).status).toHaveBeenCalledWith(403);
  });
  it("renders a read-only pick and all tied leaders", () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        TranslateContext.Provider,
        { value: (text: string) => text },
        React.createElement(WinnerPrediction, {
          league: leagueID,
          candidates: [
            { club: "A", name: "Alpha", teamScore: 10 },
            { club: "B", name: "Beta", teamScore: 10 },
          ],
          pick: "B",
          actualWinners: ["A", "B"],
          gameStart: now,
          deadline: "start",
          readOnly: true,
        }),
      ),
    );
    expect(markup).toContain("Beta");
    expect(markup).toContain("Alpha, Beta");
    expect(markup).not.toContain('role="combobox"');
  });
  it("renders a selector for an upcoming event", () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        TranslateContext.Provider,
        { value: (text: string) => text },
        React.createElement(WinnerPrediction, {
          league: leagueID,
          candidates: [{ club: "A", name: "Alpha", teamScore: null }],
          pick: null,
          actualWinners: [],
          gameStart: now + 100,
          deadline: "start",
          readOnly: false,
        }),
      ),
    );
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain("Winner pick");
  });
});
