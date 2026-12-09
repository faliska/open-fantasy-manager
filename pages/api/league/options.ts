import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import db from "../../../Modules/database";
import { getLeagueTypeOptions } from "../../../Modules/leagueTypeOptions";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== "GET") {
    res.status(405).end("Method not allowed");
    return;
  }
  if (!(await getServerSession(req, res, authOptions))) {
    res.status(401).end("Not logged in");
    return;
  }
  res.status(200).json(await getLeagueTypeOptions(db));
}
