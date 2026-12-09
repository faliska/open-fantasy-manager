import {
  parseRankingPick,
  rankingPredictionPoints,
} from "../Modules/rankingPredictions";
import db from "../Modules/database";
import { saveRankingPrediction } from "../Modules/saveRankingPrediction";
import { getRankingPredictions } from "../Modules/rankingPredictionView";
import {
  calcHistoricalPredictionPoints,
  calcPredictionsPointsNow,
} from "./calcPoints";
import { leaveLeague } from "../Modules/delete";
import leagueHandler from "../pages/api/league/[league]/index";
import predictionHandler from "../pages/api/predictions";
import { getServerSession } from "next-auth";
import type { NextApiRequest, NextApiResponse } from "next";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PredictionOutcomes from "../components/PredictionOutcomes";
import { TranslateContext } from "../Modules/context";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("../pages/api/auth/[...nextauth]", () => ({ authOptions: {} }));
jest.mock("../Modules/archive", () => ({ archive_league: jest.fn() }));

describe("ranking predictions", () => {
  const participants = [
    { club: "A", teamScore: 10 },
    { club: "B", teamScore: 8 },
    { club: "C", teamScore: 8 },
    { club: "D", teamScore: 6 },
    { club: "E", teamScore: null },
  ];

  it("awards points per exact position with ties occupying multiple positions", () => {
    expect(rankingPredictionPoints(["A", "C", "B", "D"], participants, 2)).toBe(
      8,
    );
    expect(rankingPredictionPoints(["B", "A", "C", "E"], participants, 2)).toBe(
      2,
    );
  });

  describe("ranking persistence and scoring", () => {
    const leagueID = 199997;
    const league = "ranking-integration";
    const user = 199998;
    const start = 4102444800;

    beforeEach(async () => {
      await db
        .deleteFrom("rankingPredictions")
        .where("leagueID", "=", leagueID)
        .execute();
      await db
        .deleteFrom("leagueUsers")
        .where("leagueID", "=", leagueID)
        .execute();
      await db.deleteFrom("points").where("leagueID", "=", leagueID).execute();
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
        .insertInto("leagueSettings")
        .values({
          leagueID,
          leagueName: "Ranking",
          league,
          predictionsEnabled: 1,
          predictionType: "ranking",
          seasonID: "s1",
          rankingSize: 2,
          rankingPoints: 3,
        })
        .execute();
      await db
        .insertInto("leagueUsers")
        .values([
          { leagueID, user, money: 0, admin: 1 },
          { leagueID, user: user + 1, money: 0, admin: 0 },
        ])
        .execute();
      await db
        .insertInto("clubs")
        .values([
          {
            league,
            club: "A",
            seasonID: "s1",
            gameStart: start,
            gameEnd: start + 10,
            teamScore: 10,
          },
          {
            league,
            club: "B",
            seasonID: "s1",
            gameStart: start,
            gameEnd: start + 10,
            teamScore: 8,
          },
          {
            league,
            club: "C",
            seasonID: "s1",
            gameStart: start,
            gameEnd: start + 10,
            teamScore: 8,
          },
        ])
        .execute();
    });

    afterAll(async () => {
      await db
        .deleteFrom("rankingPredictions")
        .where("leagueID", "=", leagueID)
        .execute();
      await db
        .deleteFrom("leagueUsers")
        .where("leagueID", "=", leagueID)
        .execute();
      await db.deleteFrom("points").where("leagueID", "=", leagueID).execute();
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
    });

    it("validates picks, deadlines and membership before locking the rules", async () => {
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "A"], start)).status,
      ).toBe(400);
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "Z"], start)).status,
      ).toBe(400);
      expect(
        (await saveRankingPrediction(leagueID, user + 99, ["A", "B"], start))
          .status,
      ).toBe(403);
      expect(
        (
          await db
            .selectFrom("leagueSettings")
            .select("rankingLocked")
            .where("leagueID", "=", leagueID)
            .executeTakeFirst()
        )?.rankingLocked,
      ).toBe(0);
      jest.spyOn(Date, "now").mockReturnValue((start + 1) * 1000);
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "B"], start)).status,
      ).toBe(403);
      jest.restoreAllMocks();
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "C"], start)).status,
      ).toBe(200);
      const member = await db
        .selectFrom("leagueUsers")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .where("user", "=", user)
        .executeTakeFirstOrThrow();
      expect(await calcPredictionsPointsNow(member)).toBe(6);
      const view = await getRankingPredictions(user, leagueID);
      expect(view?.events[0].picks).toEqual(["A", "C"]);
      const markup = renderToStaticMarkup(
        React.createElement(
          TranslateContext.Provider,
          { value: (text: string) => text },
          React.createElement(PredictionOutcomes, {
            league: leagueID,
            user,
            readOnly: true,
            currentMatchday: 0,
            outcome: { type: "ranking", view, deadline: "start" },
          }),
        ),
      );
      expect(markup).toContain("1. A");
      expect(markup).toContain("2. C");
    });

    it("keeps settings locked even after the first picker leaves", async () => {
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "B"], start)).status,
      ).toBe(200);
      await leaveLeague(leagueID, user);
      jest
        .mocked(getServerSession)
        .mockResolvedValue({ user: { id: user + 1 } } as never);
      await db
        .updateTable("leagueUsers")
        .set({ admin: 1 })
        .where("leagueID", "=", leagueID)
        .where("user", "=", user + 1)
        .execute();
      const res = {
        status: jest.fn().mockReturnThis(),
        end: jest.fn().mockReturnThis(),
      };
      const settings = {
        leagueName: "Ranking",
        startMoney: 1000000,
        transfers: 1,
        duplicatePlayers: 1,
        starredPercentage: 100,
        predictWinner: 1,
        predictDifference: 1,
        predictExact: 1,
        rankingScope: "overall",
        rankingSize: 2,
        rankingPoints: 3,
      };
      await leagueHandler(
        {
          method: "POST",
          query: { league: String(leagueID) },
          body: { settings },
        } as unknown as NextApiRequest,
        res as unknown as NextApiResponse,
      );
      expect(res.status).toHaveBeenCalledWith(409);
      expect(
        (
          await db
            .selectFrom("leagueSettings")
            .selectAll()
            .where("leagueID", "=", leagueID)
            .executeTakeFirst()
        )?.rankingScope,
      ).toBe("event");
    });

    it("routes authenticated event picks through the prediction API", async () => {
      await db
        .insertInto("futureClubs")
        .values({
          league,
          club: "D",
          seasonID: "s1",
          gameStart: start,
        })
        .execute();
      jest
        .mocked(getServerSession)
        .mockResolvedValue({ user: { id: user } } as never);
      const res = {
        status: jest.fn().mockReturnThis(),
        end: jest.fn().mockReturnThis(),
      };
      await predictionHandler(
        {
          method: "POST",
          body: { league: leagueID, gameStart: start, ranking: ["A", "D"] },
        } as NextApiRequest,
        res as unknown as NextApiResponse,
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(
        (await getRankingPredictions(user, leagueID))?.events[0].picks,
      ).toEqual(["A", "D"]);
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "B"], start + 1))
          .status,
      ).toBe(400);
    });

    it("requires a declared season for overall rankings", async () => {
      await db
        .updateTable("leagueSettings")
        .set({
          rankingScope: "overall",
          seasonID: null,
          winnerDeadline: "unlimited",
        })
        .where("leagueID", "=", leagueID)
        .execute();
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "B"], undefined))
          .status,
      ).toBe(400);
      expect((await getRankingPredictions(user, leagueID))?.events).toEqual([]);
    });

    it("scores archived events using their original season and start", async () => {
      await saveRankingPrediction(leagueID, user, ["A", "C"], start);
      await db
        .insertInto("historicalClubs")
        .values([
          {
            league,
            club: "A",
            seasonID: "s1",
            gameStart: start,
            time: 100,
            teamScore: 10,
          },
          {
            league,
            club: "B",
            seasonID: "s1",
            gameStart: start,
            time: 100,
            teamScore: 8,
          },
          {
            league,
            club: "C",
            seasonID: "s1",
            gameStart: start,
            time: 100,
            teamScore: 8,
          },
        ])
        .execute();
      await db
        .insertInto("points")
        .values({ leagueID, user, matchday: 1, time: 100, money: 0 })
        .execute();
      const points = await db
        .selectFrom("points")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .executeTakeFirstOrThrow();
      expect(await calcHistoricalPredictionPoints(points)).toBe(6);
      const member = await db
        .selectFrom("leagueUsers")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .where("user", "=", user)
        .executeTakeFirstOrThrow();
      expect(await calcPredictionsPointsNow(member)).toBe(0);
      expect(
        (await getRankingPredictions(user, leagueID, 1))?.events[0].picks,
      ).toEqual(["A", "C"]);
      await db
        .updateTable("historicalClubs")
        .set({ seasonID: "s2" })
        .where("league", "=", league)
        .execute();
      expect(await calcHistoricalPredictionPoints(points)).toBe(0);
    });

    it("scores an overall ranking once, only on the final archived matchday", async () => {
      await db
        .updateTable("leagueSettings")
        .set({ rankingScope: "overall", winnerDeadline: "unlimited" })
        .where("leagueID", "=", leagueID)
        .execute();
      expect(
        (await saveRankingPrediction(leagueID, user, ["A", "B"], undefined))
          .status,
      ).toBe(200);
      await db
        .updateTable("clubs")
        .set({ gameEnd: 1 })
        .where("league", "=", league)
        .execute();
      await db
        .insertInto("historicalClubs")
        .values([
          {
            league,
            club: "A",
            seasonID: "s1",
            gameStart: 10,
            time: 10,
            teamScore: 1,
          },
          {
            league,
            club: "B",
            seasonID: "s1",
            gameStart: 10,
            time: 10,
            teamScore: 1,
          },
        ])
        .execute();
      await db
        .insertInto("points")
        .values({ leagueID, user, matchday: 1, time: 10, money: 0 })
        .execute();
      const first = await db
        .selectFrom("points")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .executeTakeFirstOrThrow();
      const member = await db
        .selectFrom("leagueUsers")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .where("user", "=", user)
        .executeTakeFirstOrThrow();
      expect(await calcHistoricalPredictionPoints(first)).toBe(0);
      expect(await calcPredictionsPointsNow(member)).toBe(6);
      await db
        .insertInto("historicalClubs")
        .values([
          {
            league,
            club: "A",
            seasonID: "s1",
            gameStart: start,
            time: 20,
            teamScore: 10,
          },
          {
            league,
            club: "B",
            seasonID: "s1",
            gameStart: start,
            time: 20,
            teamScore: 8,
          },
          {
            league,
            club: "C",
            seasonID: "s1",
            gameStart: start,
            time: 20,
            teamScore: 8,
          },
        ])
        .execute();
      await db
        .insertInto("points")
        .values({ leagueID, user, matchday: 2, time: 20, money: 0 })
        .execute();
      const final = await db
        .selectFrom("points")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .where("matchday", "=", 2)
        .executeTakeFirstOrThrow();
      expect(await calcHistoricalPredictionPoints(first)).toBe(0);
      expect(await calcHistoricalPredictionPoints(final)).toBe(6);
      expect(await calcPredictionsPointsNow(member)).toBe(0);
    });
  });

  it("accepts ties crossing the last predicted position and ignores null scores", () => {
    expect(rankingPredictionPoints(["A", "C"], participants, 1)).toBe(2);
    expect(
      rankingPredictionPoints(["A", "B", "C", "D", "E"], participants, 1),
    ).toBe(4);
    expect(
      rankingPredictionPoints(["E"], [{ club: "E", teamScore: null }], 1),
    ).toBe(0);
  });

  it("rejects malformed or duplicate stored picks", () => {
    expect(parseRankingPick('["A","B"]')).toEqual(["A", "B"]);
    expect(parseRankingPick('["A","A"]')).toEqual([]);
    expect(parseRankingPick('["A",1]')).toEqual([]);
    expect(parseRankingPick("{")).toEqual([]);
  });
});
