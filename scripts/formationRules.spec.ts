import db from "../Modules/database";
import {
  defaultRosterSlots,
  parseFormationRules,
  validFormation,
  validFormationRules,
} from "../Modules/rosterSlots";
import rulesHandler from "../pages/api/league/[league]/formation";
import squadHandler, { getLeagueInfo } from "../pages/api/squad/[league]";
import inviteHandler from "../pages/api/invite/[invite]";
import { getServerSession } from "next-auth";
import type { NextApiRequest, NextApiResponse } from "next";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FormationRulesEditor from "../components/FormationRulesEditor";
import { TranslateContext } from "../Modules/context";
import type { leagueSettings } from "../types/database";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("../pages/api/auth/[...nextauth]", () => ({ authOptions: {} }));
jest.mock("next/router", () => ({
  useRouter: () => ({ asPath: "/", replace: jest.fn() }),
}));
jest.mock("./calcPoints", () => ({
  ...jest.requireActual("./calcPoints"),
  calcPointsLeague: jest.fn(),
}));

const slots = [
  { key: "driver", label: "Driver" },
  { key: "constructor", label: "Constructor" },
];
const rules = {
  total: 3,
  slots: { driver: { min: 1, max: 2 }, constructor: { min: 1, max: 2 } },
  defaultFormation: { driver: 2, constructor: 1 },
};

describe("formation rules validation", () => {
  it("renders admin controls for the configured non-football slots", () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        TranslateContext.Provider,
        { value: (text: string) => text },
        React.createElement(FormationRulesEditor, {
          settings: {
            leagueID: 1,
            rosterSlots: JSON.stringify(slots),
            formationRules: null,
          } as leagueSettings,
        }),
      ),
    );
    expect(markup).toContain("Driver");
    expect(markup).toContain("Constructor");
    expect(markup).toContain("Save formation rules");
  });
  it("accepts only integer slot counts within limits and the configured total", () => {
    expect(validFormationRules(rules, slots)).toBe(true);
    expect(validFormation({ driver: 1, constructor: 2 }, rules, slots)).toBe(
      true,
    );
    expect(validFormation({ driver: 2, constructor: 2 }, rules, slots)).toBe(
      false,
    );
    expect(
      validFormation({ driver: 1.5, constructor: 1.5 }, rules, slots),
    ).toBe(false);
    expect(
      validFormation({ driver: 2, constructor: 1, extra: 0 }, rules, slots),
    ).toBe(false);
    expect(validFormationRules({ ...rules, total: 4 }, slots)).toBe(false);
    expect(
      validFormationRules(
        { ...rules, slots: { ...rules.slots, driver: { min: 3, max: 2 } } },
        slots,
      ),
    ).toBe(false);
    expect(validFormationRules(rules, [...slots, slots[0]])).toBe(false);
    expect(parseFormationRules("bad", slots)).toBeNull();
  });
});

describe("per-league formations", () => {
  const leagueID = 199990;
  const league = "formation-integration";
  const user = 199991;
  const other = 199992;
  const playerIDs = [
    "formation-a",
    "formation-b",
    "formation-c",
    "formation-d",
  ];

  async function cleanup() {
    await db.deleteFrom("transfers").where("leagueID", "=", leagueID).execute();
    await db.deleteFrom("squad").where("leagueID", "=", leagueID).execute();
    await db.deleteFrom("invite").where("leagueID", "=", leagueID).execute();
    await db.deleteFrom("points").where("leagueID", "=", leagueID).execute();
    await db
      .deleteFrom("leagueUsers")
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .deleteFrom("leagueSettings")
      .where("leagueID", "=", leagueID)
      .execute();
    await db.deleteFrom("players").where("league", "=", league).execute();
  }
  beforeEach(async () => {
    await cleanup();
    jest
      .mocked(getServerSession)
      .mockResolvedValue({ user: { id: user } } as never);
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID,
        leagueName: "Example",
        league,
        rosterSlots: JSON.stringify(slots),
      })
      .execute();
    await db
      .insertInto("leagueUsers")
      .values([
        {
          leagueID,
          user,
          admin: 1,
          money: 0,
          formation: JSON.stringify({ driver: 4, constructor: 2 }),
        },
        {
          leagueID,
          user: other,
          admin: 0,
          money: 0,
          formation: JSON.stringify({ driver: 1, constructor: 2 }),
        },
      ])
      .execute();
    await db
      .insertInto("players")
      .values(
        playerIDs.map((uid, index) => ({
          uid,
          name: uid,
          nameAscii: uid,
          club: uid,
          league,
          position: index === 3 ? "constructor" : "driver",
          forecast: "a",
          locked: 0,
          exists: 1,
          value: 1,
          sale_price: 1,
          pictureID: 0,
          last_match: 0,
          total_points: 0,
          average_points: 0,
        })),
      )
      .execute();
    await db
      .insertInto("squad")
      .values([
        {
          leagueID,
          user,
          playeruid: playerIDs[0],
          position: "driver",
          starred: 1,
        },
        {
          leagueID,
          user,
          playeruid: playerIDs[1],
          position: "driver",
          starred: 0,
        },
        {
          leagueID,
          user,
          playeruid: playerIDs[3],
          position: "constructor",
          starred: 0,
        },
      ])
      .execute();
    await db
      .insertInto("transfers")
      .values({
        leagueID,
        buyer: user,
        seller: 0,
        playeruid: playerIDs[2],
        position: "driver",
        value: 1,
        max: 1,
      })
      .execute();
  });
  afterAll(cleanup);

  async function configure(value: unknown = rules) {
    const res = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await rulesHandler(
      {
        method: "PUT",
        query: { league: String(leagueID) },
        body: { formationRules: value },
      } as unknown as NextApiRequest,
      res as unknown as NextApiResponse,
    );
    return res;
  }
  async function squadPost(body: object) {
    const res = {
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await squadHandler(
      {
        method: "POST",
        query: { league: String(leagueID) },
        body,
      } as unknown as NextApiRequest,
      res as unknown as NextApiResponse,
    );
    return res;
  }

  it("migrates invalid formations and excess purchases without losing ownership", async () => {
    expect((await configure()).status).toHaveBeenCalledWith(200);
    const members = await db
      .selectFrom("leagueUsers")
      .selectAll()
      .where("leagueID", "=", leagueID)
      .orderBy("user")
      .execute();
    expect(JSON.parse(members[0].formation)).toEqual(rules.defaultFormation);
    expect(JSON.parse(members[1].formation)).toEqual({
      driver: 1,
      constructor: 2,
    });
    expect(
      await db
        .selectFrom("squad")
        .selectAll()
        .where("leagueID", "=", leagueID)
        .execute(),
    ).toHaveLength(3);
    expect(
      (
        await db
          .selectFrom("transfers")
          .selectAll()
          .where("leagueID", "=", leagueID)
          .executeTakeFirst()
      )?.position,
    ).toBe("bench");
    const info = await getLeagueInfo(leagueID, user);
    expect(info.formationRules).toEqual(rules);
    expect(info.players).toHaveLength(4);
  });

  it("rejects atomically when excess players are locked", async () => {
    await db
      .updateTable("players")
      .set({ locked: 1 })
      .where("uid", "in", playerIDs.slice(0, 3))
      .execute();
    expect((await configure()).status).toHaveBeenCalledWith(409);
    expect(
      (
        await db
          .selectFrom("leagueSettings")
          .select("formationRules")
          .where("leagueID", "=", leagueID)
          .executeTakeFirst()
      )?.formationRules,
    ).toBeNull();
    expect(
      (
        await db
          .selectFrom("transfers")
          .select("position")
          .where("leagueID", "=", leagueID)
          .executeTakeFirst()
      )?.position,
    ).toBe("driver");
    expect(
      (
        await db
          .selectFrom("leagueUsers")
          .select("formation")
          .where("leagueID", "=", leagueID)
          .where("user", "=", user)
          .executeTakeFirst()
      )?.formation,
    ).toBe('{"driver":4,"constructor":2}');
  });

  it("rejects incompatible subsequent changes and unauthorized or invalid settings", async () => {
    expect((await configure()).status).toHaveBeenCalledWith(200);
    const invalid = {
      ...rules,
      total: 2,
      defaultFormation: { driver: 1, constructor: 1 },
    };
    expect((await configure(invalid)).status).toHaveBeenCalledWith(409);
    expect(
      (await configure({ ...rules, total: 10 })).status,
    ).toHaveBeenCalledWith(400);
    jest
      .mocked(getServerSession)
      .mockResolvedValue({ user: { id: other } } as never);
    expect((await configure()).status).toHaveBeenCalledWith(403);
    expect(
      JSON.parse(
        (await db
          .selectFrom("leagueSettings")
          .select("formationRules")
          .where("leagueID", "=", leagueID)
          .executeTakeFirst())!.formationRules!,
      ),
    ).toEqual(rules);
  });

  it("accepts valid formations and prevents exceeding the available lineup", async () => {
    await configure();
    expect(
      (await squadPost({ formation: { driver: 3, constructor: 0 } })).status,
    ).toHaveBeenCalledWith(400);
    expect(
      (await squadPost({ formation: { driver: 1, constructor: 2 } })).status,
    ).toHaveBeenCalledWith(400);
    expect(
      (await squadPost({ playerMove: [playerIDs[1]] })).status,
    ).toHaveBeenCalledWith(200);
    expect(
      (await squadPost({ formation: { driver: 1, constructor: 2 } })).status,
    ).toHaveBeenCalledWith(200);
    expect(
      (await squadPost({ playerMove: [playerIDs[2]] })).status,
    ).toHaveBeenCalledWith(400);
    const purchase = await db
      .selectFrom("transfers")
      .select("position")
      .where("leagueID", "=", leagueID)
      .executeTakeFirst();
    expect(purchase?.position).toBe("bench");
  });

  it("assigns the configured default to new members", async () => {
    await configure();
    await db
      .insertInto("invite")
      .values({ inviteID: "formation-test-invite", leagueID })
      .execute();
    jest
      .mocked(getServerSession)
      .mockResolvedValue({ user: { id: 199993 } } as never);
    const res = {
      redirect: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    await inviteHandler(
      {
        query: { invite: "formation-test-invite" },
      } as unknown as NextApiRequest,
      res as unknown as NextApiResponse,
    );
    const member = await db
      .selectFrom("leagueUsers")
      .select("formation")
      .where("leagueID", "=", leagueID)
      .where("user", "=", 199993)
      .executeTakeFirstOrThrow();
    expect(JSON.parse(member.formation)).toEqual(rules.defaultFormation);
  });

  it("uses the chosen custom formation for automatic substitutions and scoring", async () => {
    await configure();
    await db.deleteFrom("transfers").where("leagueID", "=", leagueID).execute();
    await db
      .insertInto("squad")
      .values({
        leagueID,
        user,
        playeruid: playerIDs[2],
        position: "bench",
        starred: 0,
      })
      .execute();
    await db
      .updateTable("leagueSettings")
      .set({ top11: 1, starredPercentage: 100 })
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .updateTable("players")
      .set({ last_match: 10 })
      .where("uid", "=", playerIDs[2])
      .execute();
    await db
      .updateTable("players")
      .set({ last_match: 4 })
      .where("uid", "=", playerIDs[0])
      .execute();
    await db
      .updateTable("players")
      .set({ last_match: 3 })
      .where("uid", "=", playerIDs[3])
      .execute();
    await db
      .insertInto("points")
      .values({ leagueID, user, money: 0, matchday: 1 })
      .execute();
    const actual =
      jest.requireActual<typeof import("./calcPoints")>("./calcPoints");
    await actual.calcPointsLeague(leagueID);
    const squad = await db
      .selectFrom("squad")
      .select(["playeruid", "position"])
      .where("leagueID", "=", leagueID)
      .where("user", "=", user)
      .execute();
    expect(
      squad.find((entry) => entry.playeruid === playerIDs[2])?.position,
    ).toBe("driver");
    expect(
      squad.find((entry) => entry.playeruid === playerIDs[1])?.position,
    ).toBe("bench");
    expect(
      (
        await db
          .selectFrom("points")
          .select("fantasyPoints")
          .where("leagueID", "=", leagueID)
          .where("user", "=", user)
          .executeTakeFirst()
      )?.fantasyPoints,
    ).toBe(17);
  });

  it("retains the legacy football catalog and rejects custom unconfigured formations", async () => {
    expect((await getLeagueInfo(leagueID, user)).validFormations).toEqual([]);
    expect(
      (await squadPost({ formation: { driver: 1, constructor: 2 } })).status,
    ).toHaveBeenCalledWith(400);
    await db
      .updateTable("leagueSettings")
      .set({ rosterSlots: JSON.stringify(defaultRosterSlots) })
      .where("leagueID", "=", leagueID)
      .execute();
    const info = await getLeagueInfo(leagueID, user);
    expect(info.validFormations).toHaveLength(7);
    expect(
      (await squadPost({ formation: { gk: 1, def: 4, mid: 4, att: 2 } }))
        .status,
    ).toHaveBeenCalledWith(200);
  });
});
