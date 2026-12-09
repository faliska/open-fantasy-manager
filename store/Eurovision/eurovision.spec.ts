// Phase 6 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and football-audit.md).
//
// Regression guard for the Eurovision reference plugin: proves the generalized
// (non-football) engine can host a competition whose participants are
// countries/acts with no opponents and no home/away side, whose draftable
// slots are odds tiers rather than gk/def/mid/att, and whose core
// squad-building loop (participant -> squad -> per-event fantasy scoring)
// still works end to end.
import db from "../../Modules/database";
import { calcStarredPoints } from "../../scripts/calcPoints";
import {
  isValidPosition,
  parseFormation,
  parseRosterSlots,
} from "../../Modules/rosterSlots";
import {
  isImplementedPredictionType,
  parsePredictionType,
} from "../../Modules/predictionTypes";
import { Selectable } from "kysely";
import { LeagueUsers } from "../../types/db";
import { describe, it, expect } from "@jest/globals";
import EurovisionPlugin from "./index";
import { entries } from "./data";

const tierKeys = ["favorite", "contender", "darkhorse"];

// The plugin ignores its arguments (static snapshot), but the contract passes
// settings + past data, so we hand it empty stand-ins.
const runPlugin = () =>
  EurovisionPlugin(
    {},
    { players: [], clubs: [], timestamp: 0, transferOpen: true },
  );

describe("Eurovision plugin output", () => {
  it("exposes acts as draftable players tagged with an odds tier", async () => {
    const [, , players] = await runPlugin();
    expect(players.length).toBe(entries.length);
    for (const player of players) {
      // The draftable participant's slot is a tier, never a football position.
      expect(tierKeys).toContain(player.position);
      // One act per country: the player id is the participant/country id.
      expect(player.club).toBe(player.uid);
      expect(player.exists).toBe(true);
    }
  });

  it("exposes countries as participants with no opponent and no home side", async () => {
    const [, , , clubs] = await runPlugin();
    expect(clubs.length).toBe(entries.length);
    for (const club of clubs) {
      expect(club.league).toBe("Eurovision");
      // The whole point of the reference plugin: a single scored event with
      // no two-sided-match fields.
      expect(club.opponent).toBeUndefined();
      expect(club.home).toBeUndefined();
      expect(club.opponentScore).toBeUndefined();
      expect(typeof club.teamScore).toBe("number");
      // gameStart/gameEnd are the generic event window (the voting night).
      expect(club.gameEnd).toBeGreaterThan(club.gameStart);
    }
  });

  it("declares its own roster slots and a winner prediction type", async () => {
    const [, , , , settings] = await runPlugin();
    expect(settings).toBeDefined();
    const rosterSlots = settings?.rosterSlots as
      | { key: string; label: string }[]
      | undefined;
    expect(rosterSlots?.map((s) => s.key)).toEqual(tierKeys);
    expect(settings?.predictionType).toBe("winner");
    expect(settings?.seasonID).toBe("2024");
  });
});

describe("Eurovision config plugs into the generalized modules", () => {
  it("validates tier positions against the declared roster slots", async () => {
    const [, , , , settings] = await runPlugin();
    const rosterSlots = parseRosterSlots(JSON.stringify(settings?.rosterSlots));
    expect(rosterSlots.map((s) => s.key)).toEqual(tierKeys);
    // A tier is a valid position for this league; a football position is not.
    expect(isValidPosition("favorite", rosterSlots)).toBe(true);
    expect(isValidPosition("bench", rosterSlots)).toBe(true);
    expect(isValidPosition("gk", rosterSlots)).toBe(false);
    // A slot-keyed roster requirement parses back to itself.
    const formation = parseFormation(
      JSON.stringify({ favorite: 1, contender: 1, darkhorse: 1 }),
      rosterSlots,
    );
    expect(formation).toEqual({ favorite: 1, contender: 1, darkhorse: 1 });
  });

  it("resolves the declared prediction type as an implemented winner outcome", async () => {
    const [, , , , settings] = await runPlugin();
    const predictionType = parsePredictionType(
      settings?.predictionType as string,
    );
    // "winner" is a recognized outcome type...
    expect(predictionType).toBe("winner");
    // ...and its scoring subsystem is now implemented (see
    // Modules/winnerPredictions.ts), so the engine scores it as a single
    // winner pick instead of degrading to home/away.
    expect(isImplementedPredictionType(predictionType)).toBe(true);
  });
});

describe("Eurovision core loop: participant -> squad -> event scoring", () => {
  const leagueID = 987654;
  const user = 1;

  beforeEach(async () => {
    await db.deleteFrom("squad").where("leagueID", "=", leagueID).execute();
    await db.deleteFrom("players").where("league", "=", "Eurovision").execute();
    await db
      .deleteFrom("leagueUsers")
      .where("leagueID", "=", leagueID)
      .execute();
    await db
      .deleteFrom("leagueSettings")
      .where("leagueID", "=", leagueID)
      .execute();
  });

  it("scores a starred act drafted into a tier slot using the event points", async () => {
    const [, , players, , settings] = await runPlugin();

    // A league configured with the plugin's non-football roster slots.
    await db
      .insertInto("leagueSettings")
      .values({
        leagueID,
        league: "Eurovision",
        leagueName: "Eurovision test",
        fantasyEnabled: 1,
        starredPercentage: 100,
        rosterSlots: JSON.stringify(settings?.rosterSlots),
        predictionType: String(settings?.predictionType),
        seasonID: String(settings?.seasonID),
      })
      .execute();
    await db
      .insertInto("leagueUsers")
      .values({
        leagueID,
        user,
        money: 0,
        formation: JSON.stringify({ favorite: 1, contender: 1, darkhorse: 1 }),
      })
      .execute();

    // Draft one act per tier into the squad; the favorite is starred and
    // fielded, a second act is benched to prove the bench is excluded.
    const favorite = players.find((p) => p.position === "favorite")!;
    const darkhorse = players.find((p) => p.position === "darkhorse")!;
    for (const act of [favorite, darkhorse]) {
      await db
        .insertInto("players")
        .values({
          uid: act.uid,
          name: act.name,
          nameAscii: act.name,
          club: act.club,
          league: "Eurovision",
          position: act.position,
          value: act.value,
          sale_price: 0,
          forecast: "a",
          total_points: act.total_points ?? 0,
          average_points: act.average_points ?? 0,
          last_match: act.last_match ?? 0,
          exists: 1,
          locked: 0,
          pictureID: 0,
        })
        .execute();
    }
    await db
      .insertInto("squad")
      .values({
        leagueID,
        user,
        playeruid: favorite.uid,
        position: "favorite",
        starred: 1,
      })
      .execute();
    await db
      .insertInto("squad")
      .values({
        leagueID,
        user,
        playeruid: darkhorse.uid,
        position: "bench",
        starred: 0,
      })
      .execute();

    const leagueUser: Selectable<LeagueUsers> = {
      user,
      leagueID,
      points: 0,
      money: 0,
      formation: JSON.stringify({ favorite: 1, contender: 1, darkhorse: 1 }),
      fantasyPoints: 0,
      predictionPoints: 0,
      admin: 0,
      tutorial: 0,
    };

    // Only the starred, fielded favorite counts; its points are the event
    // (voting night) points for its country — proving the event -> points ->
    // squad-total pipeline works with non-football slots.
    expect(await calcStarredPoints(leagueUser)).toBe(favorite.last_match);
  });
});
