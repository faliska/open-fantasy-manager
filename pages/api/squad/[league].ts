import db from "#database";
import { calcPointsLeague } from "../../../scripts/calcPoints";
import { authOptions } from "../auth/[...nextauth]";
import { getServerSession } from "next-auth";
import { NextApiHandler } from "next";
import {
  BENCH_POSITION,
  Formation,
  FormationRules,
  RosterSlot,
  footballValidFormations,
  formationsEqual,
  parseFormation,
  parseFormationRules,
  parseRosterSlots,
  isFootballSlots,
  validFormation,
} from "#Modules/rosterSlots";
export interface LeagueInfo {
  formation: Formation;
  players: {
    playeruid: string;
    position: string;
    starred: boolean;
    status: string;
  }[];
  rosterSlots: RosterSlot[];
  validFormations: Formation[];
  formationRules: FormationRules | null;
  position_total: {
    [key: string]: number;
  };
}
/**
 * Retrieves information about a league.
 *
 * @param {number} league - the ID of the league
 * @param {number} user - the ID of the user
 * @return {Promise<LeagueInfo>} a Promise that resolves to the LeagueInfo object
 * @throws {string} throws an error if the league is not found
 */
export const getLeagueInfo = async (
  league: number,
  user: number,
): Promise<LeagueInfo> => {
  // Checks if the league exists
  const result = await db
    .selectFrom("leagueUsers")
    .selectAll()
    .where("leagueID", "=", league)
    .where("user", "=", user)
    .executeTakeFirst();
  if (result !== undefined) {
    const settings = await db
      .selectFrom("leagueSettings")
      .select(["rosterSlots", "formationRules"])
      .where("leagueID", "=", league)
      .executeTakeFirst();
    const rosterSlots = parseRosterSlots(settings?.rosterSlots);
    const formationRules = parseFormationRules(
      settings?.formationRules,
      rosterSlots,
    );
    const formation = parseFormation(result.formation, rosterSlots);
    const validFormations =
      !settings?.formationRules && isFootballSlots(rosterSlots)
        ? footballValidFormations
        : [];
    // Gets all the players on the team
    const squad = await db
      .selectFrom("squad")
      .select(["playeruid", "position", "starred"])
      .where("leagueID", "=", league)
      .where("user", "=", user)
      .execute();
    // Checks if a player is being sold
    const squad_with_status = await Promise.all(
      squad.map(async (player) => {
        return {
          ...player,
          status: await db
            .selectFrom("transfers")
            .select("leagueID")
            .where("leagueID", "=", league)
            .where("playeruid", "=", player.playeruid)
            .where("seller", "=", user)
            .executeTakeFirst()
            .then((e) => (e === undefined ? "" : "sell")),
        };
      }),
    );
    // Gets all the purchases
    const purchases = await db
      .selectFrom("transfers")
      .select(["playeruid", "position", "starred"])
      .where("leagueID", "=", league)
      .where("buyer", "=", user)
      .execute()
      .then((e) => e.map((player) => ({ ...player, status: "buy" })));
    // Merges the 2 lists
    const players = [...squad_with_status, ...purchases].map((e) => ({
      ...e,
      starred: Boolean(e.starred),
    }));
    const position_total: { [key: string]: number } = Object.fromEntries(
      rosterSlots.map((slot) => [slot.key, 0]),
    );
    await Promise.all(
      players
        .filter((player) => player.status !== "sell")
        .map(async (player) => {
          if (player.position !== "bench") {
            position_total[player.position] += 1;
          } else {
            position_total[
              await db
                .selectFrom("players")
                .select("position")
                .where("uid", "=", player.playeruid)
                .executeTakeFirst()
                .then((e) => e?.position ?? "unknown")
            ] += 1;
          }
        }),
    );
    return {
      formation,
      players,
      rosterSlots,
      validFormations,
      formationRules,
      position_total,
    };
  } else {
    throw "League not found";
  }
};
const handler: NextApiHandler = async (req, res) => {
  const session = await getServerSession(req, res, authOptions);
  const league = parseInt(String(req.query.league));
  if (!session) {
    res.status(401).end("Not logged in");
    return;
  }
  const user = session.user.id;
  const leagueSettings = await db
    .selectFrom("leagueSettings")
    .where("leagueID", "=", league)
    .selectAll()
    .where("archived", "=", 0)
    .executeTakeFirst();
  // Checks if the league is archived
  if (leagueSettings === undefined) {
    res.status(400).end("This league is archived");
    return;
  }
  // Checks if the league has fantasy enabled
  if (leagueSettings.fantasyEnabled === 0) {
    res.status(400).end("This league does not have fantasy enabled. ");
    return;
  }
  switch (req.method) {
    // Used to return a dictionary of all formations and your current squad and formation
    case "GET":
      await getLeagueInfo(league, user)
        .then((e) => res.status(200).json(e))
        .catch((e) => {
          // Checks if it was the league not found error
          if (e === "League not found") {
            res.status(404).end(e);
          } else {
            throw e;
          }
        });
      break;
    case "POST":
      if (
        !(await db
          .selectFrom("leagueUsers")
          .select("user")
          .where("leagueID", "=", league)
          .where("user", "=", user)
          .executeTakeFirst())
      ) {
        res.status(403).end("You are not in this league. ");
        return;
      }
      // Checks if top 11 prevents the change of formation and players
      if (
        leagueSettings.top11 &&
        (await db
          .selectFrom("data")
          .where("value1", "=", "transferOpen" + leagueSettings.league)
          .where("value2", "=", "true")
          .executeTakeFirst()) !== undefined
      ) {
        res.status(400).end("Top 11 is enabled");
        break;
      }
      // Checks if the user wants to change the formation
      const formation: Formation = req.body.formation;
      if (formation !== undefined) {
        const error = await db.transaction().execute(async (trx) => {
          const settings = await trx
            .selectFrom("leagueSettings")
            .select(["rosterSlots", "formationRules"])
            .where("leagueID", "=", league)
            .where("archived", "=", 0)
            .executeTakeFirst();
          if (!settings) return "Invalid formation";
          const slots = parseRosterSlots(settings.rosterSlots);
          const rules = parseFormationRules(settings.formationRules, slots);
          const included = rules
            ? validFormation(formation, rules, slots)
            : !!formation &&
              typeof formation === "object" &&
              !Array.isArray(formation) &&
              !settings.formationRules &&
              isFootballSlots(slots) &&
              footballValidFormations.some((e) =>
                formationsEqual(e, formation),
              );
          if (!included) return "Invalid formation";
          const [squad, purchases] = await Promise.all([
            trx
              .selectFrom("squad")
              .select("position")
              .where("leagueID", "=", league)
              .where("user", "=", user)
              .execute(),
            trx
              .selectFrom("transfers")
              .select("position")
              .where("leagueID", "=", league)
              .where("buyer", "=", user)
              .execute(),
          ]);
          if (
            slots.some(
              (slot) =>
                [...squad, ...purchases].filter(
                  (row) => row.position === slot.key,
                ).length > (formation[slot.key] ?? 0),
            )
          )
            return "Not enough spots";
          await trx
            .updateTable("leagueUsers")
            .set({ formation: JSON.stringify(formation) })
            .where("leagueID", "=", league)
            .where("user", "=", user)
            .execute();
          return null;
        });
        if (error) {
          res.status(400).end(error);
          return;
        }
      }
      const star = req.body.star;
      if (Array.isArray(star)) {
        for (let i = 0; i < star.length; i++) {
          const e = star[i];
          const player = String(e);
          // Checks if the player is on the bench
          const position = await db
            .selectFrom("squad")
            .select("position")
            .where("user", "=", user)
            .where("leagueID", "=", league)
            .where("playeruid", "=", player)
            .executeTakeFirst()
            .then(
              async (result) =>
                // If the player was not found in the squad the transfers are checked
                result?.position ??
                (await db
                  .selectFrom("transfers")
                  .select("position")
                  .where("buyer", "=", user)
                  .where("leagueID", "=", league)
                  .where("playeruid", "=", player)
                  .executeTakeFirst()
                  .then((result) => result?.position ?? "bench")),
            );
          if (position === "bench") {
            res.status(500).end("Player is not in the field");
            return;
          }
          if (
            (
              await db
                .selectFrom("players")
                .select("locked")
                .where("uid", "=", player)
                .where("league", "=", leagueSettings.league)
                .executeTakeFirst()
            )?.locked === 1
          ) {
            res.status(500).end("Player has already played");
            return;
          }
          console.log(`User ${user} starred player ${e}`);
          await db
            .updateTable("squad")
            .set({ starred: 0 })
            .where("user", "=", user)
            .where("leagueID", "=", league)
            .where((eb) =>
              eb.or([
                eb("position", "=", position),
                eb("position", "=", "bench"),
              ]),
            )
            .execute();
          await db
            .updateTable("transfers")
            .set({ starred: 0 })
            .where("buyer", "=", user)
            .where("leagueID", "=", league)
            .where((eb) =>
              eb.or([
                eb("position", "=", position),
                eb("position", "=", "bench"),
              ]),
            )
            .execute();
          await db
            .updateTable("squad")
            .set({ starred: 1 })
            .where("user", "=", user)
            .where("playeruid", "=", player)
            .where("leagueID", "=", league)
            .execute();
          await db
            .updateTable("transfers")
            .set({ starred: 1 })
            .where("buyer", "=", user)
            .where("playeruid", "=", player)
            .where("leagueID", "=", league)
            .execute();
        }
      }
      // List of players to move
      const playerMove = req.body.playerMove;
      if (Array.isArray(playerMove)) {
        for (let i = 0; i < playerMove.length; i++) {
          const e = playerMove[i];
          const error = await db.transaction().execute(async (trx) => {
            const [squad, purchases, settings, member] = await Promise.all([
              trx
                .selectFrom("squad")
                .select(["playeruid", "position"])
                .where("user", "=", user)
                .where("leagueID", "=", league)
                .execute(),
              trx
                .selectFrom("transfers")
                .select(["playeruid", "position"])
                .where("buyer", "=", user)
                .where("leagueID", "=", league)
                .execute(),
              trx
                .selectFrom("leagueSettings")
                .select(["league", "rosterSlots"])
                .where("leagueID", "=", league)
                .executeTakeFirst(),
              trx
                .selectFrom("leagueUsers")
                .select("formation")
                .where("leagueID", "=", league)
                .where("user", "=", user)
                .executeTakeFirst(),
            ]);
            const all = [...squad, ...purchases];
            const position = all.find((row) => row.playeruid === e)?.position;
            if (position === undefined || !settings || !member)
              return "Player is not your player";
            let target = BENCH_POSITION;
            if (position === BENCH_POSITION) {
              const player = await trx
                .selectFrom("players")
                .select(["position", "locked"])
                .where("uid", "=", e)
                .where("league", "=", settings.league)
                .executeTakeFirst();
              if (!player) return "Player does not exist";
              if (player.locked !== 0) return "Player is locked";
              const formation = parseFormation(
                member.formation,
                parseRosterSlots(settings.rosterSlots),
              );
              if (
                all.filter((row) => row.position === player.position).length >=
                (formation[player.position] ?? 0)
              )
                return "No more room in formation";
              target = player.position;
            }
            await trx
              .updateTable("squad")
              .set({ position: target, starred: 0 })
              .where("user", "=", user)
              .where("playeruid", "=", e)
              .where("leagueID", "=", league)
              .execute();
            await trx
              .updateTable("transfers")
              .set({ position: target, starred: 0 })
              .where("buyer", "=", user)
              .where("playeruid", "=", e)
              .where("leagueID", "=", league)
              .execute();
            return null;
          });
          if (error) {
            res.status(400).end(error);
            return;
          }
        }
      }
      // Has the point calculation update for that league
      calcPointsLeague(league);
      // If no errors happened gives a succesful result
      if (res.statusMessage === undefined)
        res.status(200).end("Successfully did commands");
      break;
    default:
      res.status(405).end(`Method ${req.method} Not Allowed`);
      break;
  }
};
export default handler;
