import db from "../Modules/database";
import {
  getLeagueTypeOption,
  rosterSnapshotKey,
} from "../Modules/leagueTypeOptions";
import { defaultRosterSlots } from "../Modules/rosterSlots";
import createLeague from "../pages/api/league/index";
import squadHandler, { getLeagueInfo } from "../pages/api/squad/[league]";
import transferHandler from "../pages/api/transfer/[league]";
import { updateData } from "./update";
import plugins from "./data";
import { getServerSession } from "next-auth";
import type { NextApiRequest, NextApiResponse } from "next";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("../pages/api/auth/[...nextauth]", () => ({ authOptions: {} }));
jest.mock("#/pages/api/auth/[...nextauth]", () => ({ authOptions: {} }), {
  virtual: true,
});
jest.mock("./data", () => ({
  __esModule: true,
  default: { "test://league-creation": jest.fn() },
}));
jest.mock("./pictures", () => ({ downloadPicture: jest.fn() }));
jest.mock("./calcPoints", () => ({
  calcPointsType: jest.fn(),
  calcPointsLeague: jest.fn(),
}));

const name = "league-creation-test";
const url = "test://league-creation";
const user = 199980;
const slots = [
  { key: "driver", label: "Driver" },
  { key: "constructor", label: "Constructor" },
];
const rules = {
  total: 3,
  slots: { driver: { min: 1, max: 2 }, constructor: { min: 1, max: 2 } },
  defaultFormation: { driver: 2, constructor: 1 },
};

describe("league creation with formation rules", () => {
  async function cleanup() {
    const leagues = await db
      .selectFrom("leagueSettings")
      .select("leagueID")
      .where("league", "=", name)
      .execute();
    for (const league of leagues) {
      await db
        .deleteFrom("transfers")
        .where("leagueID", "=", league.leagueID)
        .execute();
      await db
        .deleteFrom("points")
        .where("leagueID", "=", league.leagueID)
        .execute();
      await db
        .deleteFrom("squad")
        .where("leagueID", "=", league.leagueID)
        .execute();
      await db
        .deleteFrom("leagueUsers")
        .where("leagueID", "=", league.leagueID)
        .execute();
      await db
        .deleteFrom("leagueSettings")
        .where("leagueID", "=", league.leagueID)
        .execute();
    }
    await db.deleteFrom("players").where("league", "=", name).execute();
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
    ]) {
      await db
        .deleteFrom("data")
        .where("value1", "=", `${key}${name}`)
        .execute();
    }
  }
  beforeEach(async () => {
    await cleanup();
    jest
      .mocked(getServerSession)
      .mockResolvedValue({ user: { id: user } } as never);
    jest.mocked(plugins[url]).mockReset();
    await db
      .insertInto("plugins")
      .values({
        name,
        url,
        enabled: 1,
        installed: 1,
        settings: "{}",
        version: "1",
      })
      .execute();
    await db
      .insertInto("data")
      .values({ value1: `transferOpen${name}`, value2: "true" })
      .execute();
  });
  afterAll(cleanup);

  async function refresh(settings?: { rosterSlots?: typeof slots }) {
    jest
      .mocked(plugins[url])
      .mockResolvedValue([true, 100, [], [], settings] as never);
    await updateData(url);
  }
  async function create(formationRules?: unknown) {
    const res = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await createLeague(
      {
        method: "POST",
        body: {
          leagueType: name,
          name: "Test",
          startMoney: 1000000,
          ...(formationRules === undefined ? {} : { formationRules }),
        },
      } as NextApiRequest,
      res as unknown as NextApiResponse,
    );
    return res;
  }

  it("waits for a successful plugin update instead of assuming football", async () => {
    expect((await getLeagueTypeOption(db, name))?.rosterSlots).toBeNull();
    expect((await create(rules)).status).toHaveBeenCalledWith(409);
    expect(
      await db
        .selectFrom("leagueSettings")
        .select("leagueID")
        .where("league", "=", name)
        .execute(),
    ).toHaveLength(0);
    await refresh({ rosterSlots: slots });
    expect((await getLeagueTypeOption(db, name))?.rosterSlots).toEqual(slots);
  });

  it("rejects missing, invalid and stale rules, and creates a usable custom squad", async () => {
    await refresh({ rosterSlots: slots });
    expect((await create()).status).toHaveBeenCalledWith(400);
    expect((await create({ ...rules, total: 4 })).status).toHaveBeenCalledWith(
      400,
    );
    expect(
      (await create({ ...rules, slots: { driver: { min: 0, max: 3 } } }))
        .status,
    ).toHaveBeenCalledWith(400);
    expect(
      await db
        .selectFrom("leagueSettings")
        .select("leagueID")
        .where("league", "=", name)
        .execute(),
    ).toHaveLength(0);
    expect((await create(rules)).status).toHaveBeenCalledWith(200);
    const league = await db
      .selectFrom("leagueSettings")
      .selectAll()
      .where("league", "=", name)
      .executeTakeFirstOrThrow();
    expect(JSON.parse(league.formationRules!)).toEqual(rules);
    const info = await getLeagueInfo(league.leagueID, user);
    expect(info.formation).toEqual(rules.defaultFormation);
    expect(info.formationRules).toEqual(rules);
    await db
      .insertInto("players")
      .values({
        uid: "league-creation-driver",
        name: "Driver",
        nameAscii: "Driver",
        club: "Driver",
        league: name,
        position: "driver",
        forecast: "a",
        locked: 0,
        exists: 1,
        value: 1,
        sale_price: 1,
        pictureID: 0,
        last_match: 0,
        total_points: 0,
        average_points: 0,
      })
      .execute();
    const transfer = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await transferHandler(
      {
        method: "POST",
        query: { league: String(league.leagueID) },
        body: { playeruid: "league-creation-driver", amount: 1 },
      } as unknown as NextApiRequest,
      transfer as unknown as NextApiResponse,
    );
    expect(transfer.status).toHaveBeenCalledWith(200);
    expect((await getLeagueInfo(league.leagueID, user)).players).toEqual([
      expect.objectContaining({
        playeruid: "league-creation-driver",
        status: "buy",
      }),
    ]);
    const squad = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await squadHandler(
      {
        method: "POST",
        query: { league: String(league.leagueID) },
        body: { formation: { driver: 1, constructor: 2 } },
      } as unknown as NextApiRequest,
      squad as unknown as NextApiResponse,
    );
    expect(squad.status).toHaveBeenCalledWith(200);
  });

  it("keeps legacy football creation and ignores stale cached slot metadata", async () => {
    await db
      .insertInto("data")
      .values({ value1: `rosterSlots${name}`, value2: JSON.stringify(slots) })
      .execute();
    await refresh();
    expect((await getLeagueTypeOption(db, name))?.rosterSlots).toEqual(
      defaultRosterSlots,
    );
    expect((await create()).status).toHaveBeenCalledWith(200);
    const league = await db
      .selectFrom("leagueSettings")
      .selectAll()
      .where("league", "=", name)
      .executeTakeFirstOrThrow();
    expect(league.formationRules).toBeNull();
    expect((await getLeagueInfo(league.leagueID, user)).formation).toEqual({
      gk: 1,
      def: 4,
      mid: 4,
      att: 2,
    });
  });

  it("rejects stale versions, locked updates and invalid plugin slots", async () => {
    await refresh({ rosterSlots: slots });
    await db
      .updateTable("plugins")
      .set({ version: "2" })
      .where("url", "=", url)
      .execute();
    expect((await create(rules)).status).toHaveBeenCalledWith(409);
    await refresh({ rosterSlots: slots });
    await db
      .insertInto("data")
      .values({ value1: `locked${name}`, value2: "locked" })
      .execute();
    expect((await create(rules)).status).toHaveBeenCalledWith(409);
    await db.deleteFrom("data").where("value1", "=", `locked${name}`).execute();
    await refresh({ rosterSlots: [slots[0], slots[0]] });
    expect((await getLeagueTypeOption(db, name))?.rosterSlots).toBeNull();
    expect((await create(rules)).status).toHaveBeenCalledWith(409);
  });

  it("rejects disabled plugins and malformed snapshots", async () => {
    await refresh({ rosterSlots: slots });
    await db
      .updateTable("data")
      .set({ value2: "invalid json" })
      .where("value1", "=", rosterSnapshotKey(name))
      .execute();
    expect((await create(rules)).status).toHaveBeenCalledWith(409);
    await db
      .updateTable("plugins")
      .set({ enabled: 0 })
      .where("url", "=", url)
      .execute();
    expect((await create(rules)).status).toHaveBeenCalledWith(404);
  });

  it("uses the correct legacy formation when football slots are reordered", async () => {
    await refresh({ rosterSlots: [...defaultRosterSlots].reverse() });
    expect((await create()).status).toHaveBeenCalledWith(200);
    const league = await db
      .selectFrom("leagueSettings")
      .select("leagueID")
      .where("league", "=", name)
      .executeTakeFirstOrThrow();
    expect((await getLeagueInfo(league.leagueID, user)).formation).toEqual({
      gk: 1,
      def: 4,
      mid: 4,
      att: 2,
    });
  });

  it("releases the lock when an update fails after acquiring it", async () => {
    await refresh({ rosterSlots: slots });
    await db
      .updateTable("plugins")
      .set({ settings: "invalid json" })
      .where("url", "=", url)
      .execute();
    await expect(updateData(url)).rejects.toThrow();
    expect(
      await db
        .selectFrom("data")
        .select("value1")
        .where("value1", "=", `locked${name}`)
        .executeTakeFirst(),
    ).toBeUndefined();
    expect((await create(rules)).status).toHaveBeenCalledWith(409);
  });

  it("invalidates old metadata when an update fails", async () => {
    await refresh({ rosterSlots: slots });
    jest
      .mocked(plugins[url])
      .mockRejectedValueOnce(new Error("plugin failure"));
    await updateData(url);
    expect(
      await db
        .selectFrom("data")
        .select("value1")
        .where("value1", "=", rosterSnapshotKey(name))
        .executeTakeFirst(),
    ).toBeUndefined();
    expect((await create(rules)).status).toHaveBeenCalledWith(409);
  });
});
