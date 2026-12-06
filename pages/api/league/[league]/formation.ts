import { getServerSession } from "next-auth";
import type { NextApiRequest, NextApiResponse } from "next";
import db from "../../../../Modules/database";
import {
  BENCH_POSITION,
  parseFormation,
  parseRosterSlots,
  validFormation,
  validFormationRules,
} from "../../../../Modules/rosterSlots";
import { calcPointsLeague } from "../../../../scripts/calcPoints";
import { authOptions } from "../../auth/[...nextauth]";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== "PUT") {
    res.status(405).end("Method not allowed");
    return;
  }
  const session = await getServerSession(req, res, authOptions);
  if (!session) {
    res.status(401).end("Not logged in");
    return;
  }
  const leagueID = Number(req.query.league);
  const result = await db.transaction().execute(async (trx) => {
    const admin = await trx
      .selectFrom("leagueUsers")
      .select("user")
      .where("leagueID", "=", leagueID)
      .where("user", "=", session.user.id)
      .where("admin", "=", 1)
      .executeTakeFirst();
    const settings = await trx
      .selectFrom("leagueSettings")
      .select(["league", "rosterSlots", "formationRules"])
      .where("leagueID", "=", leagueID)
      .where("archived", "=", 0)
      .executeTakeFirst();
    if (!admin || !settings)
      return { status: 403, message: "Not a league admin" };
    const slots = parseRosterSlots(settings.rosterSlots);
    const rules: unknown = req.body?.formationRules;
    if (!validFormationRules(rules, slots)) {
      return { status: 400, message: "Invalid formation rules" };
    }
    const firstConfiguration = settings.formationRules === null;
    const members = await trx
      .selectFrom("leagueUsers")
      .select(["user", "formation"])
      .where("leagueID", "=", leagueID)
      .execute();
    const updates: { user: number; formation: string }[] = [];
    const benchSquad: { user: number; playeruid: string }[] = [];
    const benchTransfers: {
      buyer: number;
      seller: number;
      playeruid: string;
    }[] = [];
    for (const member of members) {
      const current = parseFormation(member.formation, slots);
      const formation = validFormation(current, rules, slots)
        ? current
        : rules.defaultFormation;
      if (!firstConfiguration && !validFormation(current, rules, slots)) {
        return {
          status: 409,
          message: "Existing formation conflicts with these rules",
        };
      }
      const [squad, purchases] = await Promise.all([
        trx
          .selectFrom("squad")
          .selectAll()
          .where("leagueID", "=", leagueID)
          .where("user", "=", member.user)
          .execute(),
        trx
          .selectFrom("transfers")
          .selectAll()
          .where("leagueID", "=", leagueID)
          .where("buyer", "=", member.user)
          .execute(),
      ]);
      const fielded = [
        ...squad.map((row) => ({ ...row, kind: "squad" as const })),
        ...purchases.map((row) => ({ ...row, kind: "transfer" as const })),
      ].filter((row) => row.position !== BENCH_POSITION);
      const players = await trx
        .selectFrom("players")
        .select(["uid", "locked"])
        .where("league", "=", settings.league)
        .where(
          "uid",
          "in",
          fielded.map((row) => row.playeruid),
        )
        .execute();
      const locked = new Map(players.map((row) => [row.uid, row.locked !== 0]));
      fielded.sort(
        (a, b) =>
          Number(locked.get(b.playeruid) ?? true) -
            Number(locked.get(a.playeruid) ?? true) ||
          b.starred - a.starred ||
          a.playeruid.localeCompare(b.playeruid) ||
          a.kind.localeCompare(b.kind),
      );
      const counts: Record<string, number> = Object.fromEntries(
        slots.map((slot) => [slot.key, 0]),
      );
      for (const row of fielded) {
        if (
          Object.prototype.hasOwnProperty.call(counts, row.position) &&
          counts[row.position] < (formation[row.position] ?? 0)
        ) {
          counts[row.position]++;
          continue;
        }
        if (!firstConfiguration) {
          return {
            status: 409,
            message: "Existing squad conflicts with these rules",
          };
        }
        if (locked.get(row.playeruid) !== false) {
          return {
            status: 409,
            message: "Cannot move a locked player to the bench",
          };
        }
        if (row.kind === "squad")
          benchSquad.push({ user: member.user, playeruid: row.playeruid });
        else
          benchTransfers.push({
            buyer: row.buyer,
            seller: row.seller,
            playeruid: row.playeruid,
          });
      }
      if (firstConfiguration)
        updates.push({
          user: member.user,
          formation: JSON.stringify(formation),
        });
    }
    for (const row of benchSquad) {
      await trx
        .updateTable("squad")
        .set({ position: BENCH_POSITION, starred: 0 })
        .where("leagueID", "=", leagueID)
        .where("user", "=", row.user)
        .where("playeruid", "=", row.playeruid)
        .execute();
    }
    for (const row of benchTransfers) {
      await trx
        .updateTable("transfers")
        .set({ position: BENCH_POSITION, starred: 0 })
        .where("leagueID", "=", leagueID)
        .where("buyer", "=", row.buyer)
        .where("seller", "=", row.seller)
        .where("playeruid", "=", row.playeruid)
        .execute();
    }
    for (const row of updates) {
      await trx
        .updateTable("leagueUsers")
        .set({ formation: row.formation })
        .where("leagueID", "=", leagueID)
        .where("user", "=", row.user)
        .execute();
    }
    await trx
      .updateTable("leagueSettings")
      .set({ formationRules: JSON.stringify(rules) })
      .where("leagueID", "=", leagueID)
      .execute();
    return {
      status: 200,
      message: "Saved formation rules",
      migrated: firstConfiguration,
    };
  });
  if (result.migrated) await calcPointsLeague(leagueID, false);
  res.status(result.status).end(result.message);
}
