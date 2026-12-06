import { NextApiRequest, NextApiResponse } from "next";
import db from "../../../Modules/database";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import {
  isFootballSlots,
  validFormationRules,
} from "../../../Modules/rosterSlots";
import { getLeagueTypeOption } from "../../../Modules/leagueTypeOptions";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const session = await getServerSession(req, res, authOptions);
  if (session) {
    switch (req.method) {
      // Used to create a new league
      case "POST":
        // Generates the next id
        const id = Math.floor(Math.random() * 2 ** 35);
        const leagueType = req.body.leagueType;
        if (req.body.name == "") {
          res.status(500).end("Invalid league name given");
          break;
        }
        if (typeof leagueType !== "string" || !leagueType) {
          res.status(404).end("Invalid league type given");
          break;
        }
        const result = await db.transaction().execute(async (trx) => {
          if (
            await trx
              .selectFrom("leagueSettings")
              .select("leagueID")
              .where("leagueID", "=", id)
              .executeTakeFirst()
          ) {
            return { status: 500, message: "Failed to create league" };
          }
          const option = await getLeagueTypeOption(trx, leagueType);
          if (!option)
            return { status: 404, message: "Invalid league type given" };
          if (!option.rosterSlots)
            return { status: 409, message: "Plugin data is not ready" };
          const rawRules: unknown = req.body.formationRules;
          if (
            (!isFootballSlots(option.rosterSlots) || rawRules !== undefined) &&
            !validFormationRules(rawRules, option.rosterSlots)
          ) {
            return { status: 400, message: "Invalid formation rules" };
          }
          const rules = validFormationRules(rawRules, option.rosterSlots)
            ? rawRules
            : null;
          const startMoney = parseInt(req.body.startMoney);
          const settings: {
            leagueName: string;
            leagueID: number;
            league: string;
            startMoney?: number;
            rosterSlots: string;
            formationRules?: string;
            predictionType?: string;
            winnerScope?: string;
            seasonID?: string;
          } = {
            leagueName: req.body.name,
            leagueID: id,
            league: leagueType,
            rosterSlots: JSON.stringify(option.rosterSlots),
          };
          if (rules) settings.formationRules = JSON.stringify(rules);
          if (startMoney > 0) {
            settings.startMoney = startMoney;
          }
          // Seed the plugin-declared roster, prediction, and season settings so
          // new leagues use the correct competition shape immediately.
          for (const key of [
            "predictionType",
            "winnerScope",
            "seasonID",
          ] as const) {
            const stored = await trx
              .selectFrom("data")
              .select("value2")
              .where("value1", "=", `${key}${leagueType}`)
              .executeTakeFirst();
            if (stored) {
              settings[key] = stored.value2;
            }
          }
          await trx.insertInto("leagueSettings").values(settings).execute();
          await trx
            .insertInto("leagueUsers")
            .values({
              leagueID: id,
              user: session.user.id,
              admin: 1,
              formation: rules
                ? JSON.stringify(rules.defaultFormation)
                : JSON.stringify({ gk: 1, def: 4, mid: 4, att: 2 }),
              money: await trx
                .selectFrom("leagueSettings")
                .select("startMoney")
                .where("leagueID", "=", id)
                .executeTakeFirst()
                .then((e) => (e ? e.startMoney : 0)),
            })
            .execute();
          // Checks if the game is in a transfer period and if yes it starts the first matchday automatically
          const transferClosed =
            (await trx
              .selectFrom("data")
              .where("value1", "=", "transferOpen" + leagueType)
              .where("value2", "=", "true")
              .select("value2")
              .executeTakeFirst()) === undefined;
          if (transferClosed) {
            await trx
              .insertInto("points")
              .values({
                leagueID: id,
                user: session.user.id,
                money: 0,
                matchday: 1,
              })
              .execute();
          }
          return { status: 200, message: "Created League" };
        });
        res.status(result.status).end(result.message);
        if (result.status !== 200) break;
        console.log(
          `User ${session.user.id} created league with id ${id} and name ${req.body.name}`,
        );
        break;
      case "GET": // Returns all leagues and archived leagues the user is in
        res.status(200).json({
          leagues: await db
            .selectFrom("leagueSettings")
            .selectAll()
            .where((eb) => {
              return eb
                .exists(
                  eb
                    .selectFrom("leagueUsers")
                    .select("league")
                    .where("user", "=", session.user.id)
                    .whereRef(
                      "leagueSettings.leagueID",
                      "=",
                      "leagueUsers.leagueID",
                    ),
                )
                .and(eb("archived", "=", 0));
            })
            .execute(),
          archived: await db
            .selectFrom("leagueSettings")
            .selectAll()
            .where((eb) => {
              return eb
                .exists(
                  eb
                    .selectFrom("leagueUsers")
                    .select("league")
                    .where("user", "=", session.user.id)
                    .whereRef(
                      "leagueSettings.leagueID",
                      "=",
                      "leagueUsers.leagueID",
                    ),
                )
                .and(eb("archived", "!=", 0));
            })
            .orderBy("archived", "desc")
            .execute(),
        });
        break;
      default:
        res.status(405).end(`Method ${req.method} Not Allowed`);
        break;
    }
  } else {
    res.status(401).end("Not logged in");
  }
}
export interface LeagueListResult {
  leagues: LeagueListPart[];
  archived: LeagueListPart[];
}
export interface LeagueListPart {
  leagueName: string;
  leagueID: number;
}
