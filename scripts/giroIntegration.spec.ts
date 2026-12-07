import db from "../Modules/database";
import { updateData } from "./update";
import transferHandler from "../pages/api/transfer/[league]";
import squadHandler from "../pages/api/squad/[league]";
import { getServerSession } from "next-auth";
import type { NextApiRequest, NextApiResponse } from "next";
import {
  fetchCalendar,
  fetchPlacings,
  fetchRiders,
} from "../store/Giro/official";

jest.mock("./data", () => ({
  __esModule: true,
  default: {
    "test://giro-integration": async (
      settings: unknown,
      past: { clubs: Array<{ league: string }> },
    ) => {
      const result = await jest
        .requireActual("../store/Giro/index")
        .default(settings, {
          ...past,
          clubs: past.clubs.map((club) =>
            club.league === "giro-integration-test"
              ? { ...club, league: "Giro" }
              : club,
          ),
        });
      result[3] = result[3].map((club: object) => ({
        ...club,
        league: "giro-integration-test",
      }));
      return result;
    },
  },
}));
jest.mock("./pictures", () => ({ downloadPicture: jest.fn() }));
jest.mock("../store/Giro/official", () => ({
  fetchCalendar: jest.fn(),
  fetchPlacings: jest.fn(),
  fetchRiders: jest.fn(),
}));
jest.mock("../store/Giro/wikidata", () => ({ compareWikidata: jest.fn() }));
jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("../pages/api/auth/[...nextauth]", () => ({ authOptions: {} }));
jest.mock("#/pages/api/auth/[...nextauth]", () => ({ authOptions: {} }), {
  virtual: true,
});

describe("Giro integration with matchdays", () => {
  const league = "giro-integration-test";
  const url = "test://giro-integration";
  const leagueID = 199970;
  const otherLeagueID = 199972;
  const otherLeague = "giro-isolation-test";
  const user = 199971;
  const start = Date.UTC(2026, 4, 1) / 1000;
  const riders = Array.from({ length: 11 }, (_, index) => ({
    id: `integration-rider-${index + 1}`,
    name: `Rider ${index + 1}`,
  }));
  const stages = Array.from({ length: 21 }, (_, index) => ({
    number: index + 1,
    start: start + index * 86400,
  }));
  const settings = {
    year: "2026",
    wikidataRace: "Q123",
    roles: JSON.stringify(
      Object.fromEntries(riders.map((rider) => [rider.id, "gc"])),
    ),
  };
  let clock: jest.SpyInstance;
  let fetchSpy: jest.SpyInstance;

  async function cleanup() {
    await db
      .deleteFrom("futurePredictions")
      .where("leagueID", "=", otherLeagueID)
      .execute();
    await db
      .deleteFrom("futureClubs")
      .where("league", "=", otherLeague)
      .execute();
    for (const table of [
      "historicalPredictions",
      "predictions",
      "historicalSquad",
      "squad",
      "historicalTransfers",
      "transfers",
      "points",
      "leagueUsers",
      "leagueSettings",
    ] as const) {
      await db
        .deleteFrom(table)
        .where("leagueID", "in", [leagueID, otherLeagueID])
        .execute();
    }
    for (const table of [
      "historicalPlayers",
      "historicalClubs",
      "futureClubs",
      "clubs",
      "players",
    ] as const) {
      await db.deleteFrom(table).where("league", "=", league).execute();
    }
    await db.deleteFrom("plugins").where("url", "=", url).execute();
    for (const key of [
      "rosterSnapshot",
      "rosterSlots",
      "locked",
      "transferOpen",
      "countdown",
      "playerUpdate",
      "update",
      "seasonID",
      "predictionType",
      "winnerScope",
      "blockUnavailablePurchases",
    ]) {
      await db
        .deleteFrom("data")
        .where("value1", "=", `${key}${league}`)
        .execute();
    }
  }

  beforeAll(async () => {
    await cleanup();
    clock = jest.spyOn(Date, "now").mockReturnValue((start - 3600) * 1000);
    fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue(new Response());
    jest
      .mocked(getServerSession)
      .mockResolvedValue({ user: { id: user } } as never);
    jest.mocked(fetchCalendar).mockResolvedValue(stages);
    jest.mocked(fetchRiders).mockResolvedValue(riders);
    jest.mocked(fetchPlacings).mockResolvedValue({
      placings: riders
        .slice(0, 10)
        .map((rider, index) => ({ ...rider, rank: index + 1 })),
      withdrawals: [riders[10].id],
    });
    await db
      .insertInto("plugins")
      .values({
        name: league,
        url,
        enabled: 1,
        installed: 1,
        version: "1",
        settings: JSON.stringify(settings),
      })
      .execute();
    await db
      .insertInto("data")
      .values({ value1: `transferOpen${league}`, value2: "true" })
      .execute();
  });
  afterAll(async () => {
    clock.mockRestore();
    fetchSpy.mockRestore();
    await cleanup();
  });

  it("scores a drafted rider and a stage winner pick, then archives the stage", async () => {
    await updateData(url);
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID,
        leagueName: "Giro integration",
        league,
        rosterSlots: JSON.stringify([
          { key: "gc", label: "General classification" },
          { key: "sprinter", label: "Sprinter" },
          { key: "climber", label: "Climber" },
        ]),
        predictionType: "winner",
        winnerScope: "event",
        seasonID: "giro-2026",
        predictWinner: 5,
        top11: 0,
      })
      .execute();
    await db
      .insertInto("leagueUsers")
      .values({
        leagueID,
        user,
        admin: 1,
        money: 2000000,
        formation: JSON.stringify({ gc: 1, sprinter: 0, climber: 0 }),
      })
      .execute();
    const uid = `giro-${riders[0].id}`;
    const transfer = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await transferHandler(
      {
        method: "POST",
        query: { league: String(leagueID) },
        body: { playeruid: uid, amount: 1000000 },
      } as unknown as NextApiRequest,
      transfer as unknown as NextApiResponse,
    );
    expect(transfer.status).toHaveBeenCalledWith(200);
    const squad = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await squadHandler(
      {
        method: "POST",
        query: { league: String(leagueID) },
        body: { playerMove: [uid] },
      } as unknown as NextApiRequest,
      squad as unknown as NextApiResponse,
    );
    expect(squad.status).toHaveBeenCalledWith(200);
    await db
      .insertInto("predictions")
      .values({
        leagueID,
        user,
        club: uid,
        league,
        gameStart: start,
        home: null,
        away: null,
      })
      .execute();
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID: otherLeagueID,
        leagueName: "Other",
        league: otherLeague,
      })
      .execute();
    await db
      .insertInto("leagueUsers")
      .values({ leagueID: otherLeagueID, user, money: 0 })
      .execute();
    await db
      .insertInto("squad")
      .values({
        leagueID: otherLeagueID,
        user,
        playeruid: "unrelated",
        position: "bench",
        starred: 0,
      })
      .execute();
    await db
      .insertInto("predictions")
      .values({
        leagueID: otherLeagueID,
        user,
        club: "unrelated",
        league: otherLeague,
        gameStart: start,
        home: 1,
        away: 0,
      })
      .execute();
    await db
      .insertInto("futurePredictions")
      .values({
        leagueID: otherLeagueID,
        user,
        club: "unrelated",
        league: otherLeague,
        gameStart: start,
        home: 1,
        away: 0,
      })
      .execute();
    await db
      .insertInto("futureClubs")
      .values({
        club: "unrelated",
        league: otherLeague,
        gameStart: start,
        fullName: null,
        home: 1,
        opponent: "other",
        seasonID: null,
      })
      .execute();

    clock.mockReturnValue((start + 60) * 1000);
    await updateData(url);
    await db
      .updateTable("data")
      .set({ value2: String(start + 20 * 3600 + 1) })
      .where("value1", "=", `playerUpdate${league}`)
      .execute();
    clock.mockReturnValue((start + 20 * 3600 + 30) * 1000);
    await updateData(url);
    const retiredUid = `giro-${riders[10].id}`;
    expect(
      await db
        .selectFrom("players")
        .select("forecast")
        .where("uid", "=", retiredUid)
        .where("league", "=", league)
        .executeTakeFirstOrThrow(),
    ).toEqual({ forecast: "m" });
    const club = await db
      .selectFrom("clubs")
      .selectAll()
      .where("league", "=", league)
      .where("club", "=", uid)
      .executeTakeFirstOrThrow();
    expect(club).toMatchObject({ opponent: null, home: null, teamScore: 25 });
    const points = await db
      .selectFrom("leagueUsers")
      .select(["fantasyPoints", "predictionPoints"])
      .where("leagueID", "=", leagueID)
      .where("user", "=", user)
      .executeTakeFirstOrThrow();
    expect(points).toEqual({ fantasyPoints: 25, predictionPoints: 5 });

    // Simulate an interrupted calculation after the source data was stored.
    await db
      .updateTable("leagueUsers")
      .set({ fantasyPoints: 0, predictionPoints: 0, points: 0 })
      .where("leagueID", "=", leagueID)
      .where("user", "=", user)
      .execute();
    await db
      .updateTable("points")
      .set({ fantasyPoints: 0, predictionPoints: 0, points: 0 })
      .where("leagueID", "=", leagueID)
      .where("user", "=", user)
      .execute();
    clock.mockReturnValue((start + 20 * 3600 + 60) * 1000);
    await updateData(url);
    expect(
      await db
        .selectFrom("leagueUsers")
        .select(["fantasyPoints", "predictionPoints"])
        .where("leagueID", "=", leagueID)
        .where("user", "=", user)
        .executeTakeFirstOrThrow(),
    ).toEqual({ fantasyPoints: 25, predictionPoints: 5 });
    const history = await db
      .selectFrom("historicalClubs")
      .select(["gameStart", "teamScore"])
      .where("league", "=", league)
      .where("club", "=", uid)
      .executeTakeFirstOrThrow();
    expect(history).toEqual({ gameStart: start, teamScore: 25 });
    const current = await db
      .selectFrom("clubs")
      .select("gameStart")
      .where("league", "=", league)
      .where("club", "=", uid)
      .executeTakeFirstOrThrow();
    expect(current.gameStart).toBe(stages[1].start);
    const blockedPurchase = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    const offerRequest = {
      method: "POST",
      query: { league: String(leagueID) },
      body: { playeruid: retiredUid, amount: 1000000 },
    } as unknown as NextApiRequest;
    await transferHandler(
      offerRequest,
      blockedPurchase as unknown as NextApiResponse,
    );
    expect(blockedPurchase.status).toHaveBeenCalledWith(400);
    expect(blockedPurchase.end).toHaveBeenCalledWith(
      "Unavailable players cannot be purchased",
    );
    const pending = {
      leagueID,
      seller: 0,
      buyer: user,
      playeruid: retiredUid,
      value: 1000000,
      max: 1000000,
    };
    await db.insertInto("transfers").values(pending).execute();
    await transferHandler(
      offerRequest,
      blockedPurchase as unknown as NextApiResponse,
    );
    expect(
      await db
        .selectFrom("transfers")
        .select(["value", "max"])
        .where("leagueID", "=", leagueID)
        .where("playeruid", "=", retiredUid)
        .executeTakeFirstOrThrow(),
    ).toEqual({ value: 1000000, max: 1000000 });
    await db
      .deleteFrom("transfers")
      .where("leagueID", "=", leagueID)
      .where("playeruid", "=", retiredUid)
      .execute();
    await db
      .updateTable("data")
      .set({ value2: "false" })
      .where("value1", "=", `blockUnavailablePurchases${league}`)
      .execute();
    const unrestricted = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await transferHandler(
      offerRequest,
      unrestricted as unknown as NextApiResponse,
    );
    expect(unrestricted.status).toHaveBeenCalledWith(200);
    const cancel = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await transferHandler(
      {
        ...offerRequest,
        body: { playeruid: retiredUid, amount: 0 },
      } as NextApiRequest,
      cancel as unknown as NextApiResponse,
    );
    expect(cancel.status).toHaveBeenCalledWith(200);
    await db
      .updateTable("data")
      .set({ value2: "true" })
      .where("value1", "=", `blockUnavailablePurchases${league}`)
      .execute();
    expect(
      await db
        .selectFrom("predictions")
        .selectAll()
        .where("leagueID", "=", otherLeagueID)
        .execute(),
    ).toHaveLength(1);
    expect(
      await db
        .selectFrom("futurePredictions")
        .selectAll()
        .where("leagueID", "=", otherLeagueID)
        .execute(),
    ).toHaveLength(1);
    expect(
      await db
        .selectFrom("futureClubs")
        .selectAll()
        .where("league", "=", otherLeague)
        .execute(),
    ).toHaveLength(1);
    expect(
      await db
        .selectFrom("historicalSquad")
        .selectAll()
        .where("leagueID", "=", otherLeagueID)
        .execute(),
    ).toHaveLength(0);

    await db
      .insertInto("predictions")
      .values({
        leagueID,
        user,
        club: `giro-${riders[1].id}`,
        league,
        gameStart: stages[1].start,
        home: null,
        away: null,
      })
      .execute();
    clock.mockReturnValue((stages[1].start + 60) * 1000);
    await updateData(url);
    jest.mocked(fetchPlacings).mockResolvedValue({
      placings: [riders[1], riders[0], ...riders.slice(2, 10)].map(
        (rider, index) => ({
          ...rider,
          rank: index + 1,
        }),
      ),
      withdrawals: [],
    });
    clock.mockReturnValue((stages[1].start + 20 * 3600) * 1000);
    await updateData(url);
    expect(
      await db
        .selectFrom("leagueUsers")
        .select(["fantasyPoints", "predictionPoints"])
        .where("leagueID", "=", leagueID)
        .where("user", "=", user)
        .executeTakeFirstOrThrow(),
    ).toEqual({ fantasyPoints: 43, predictionPoints: 10 });

    await db
      .updateTable("data")
      .set({ value2: "true" })
      .where("value1", "=", `transferOpen${league}`)
      .execute();
    await db
      .updateTable("leagueSettings")
      .set({ transfers: 100 })
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .insertInto("squad")
      .values({
        leagueID,
        user,
        playeruid: retiredUid,
        position: "bench",
        starred: 0,
      })
      .execute();
    const sale = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await transferHandler(
      {
        ...offerRequest,
        body: { playeruid: retiredUid, amount: -1000000 },
      } as NextApiRequest,
      sale as unknown as NextApiResponse,
    );
    expect(sale.status).toHaveBeenCalledWith(200);
    expect(
      await db
        .selectFrom("squad")
        .select("playeruid")
        .where("leagueID", "=", leagueID)
        .where("user", "=", user)
        .where("playeruid", "=", retiredUid)
        .executeTakeFirst(),
    ).toEqual({ playeruid: retiredUid });
  });
});
