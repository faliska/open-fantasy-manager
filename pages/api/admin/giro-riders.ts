import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "#/pages/api/auth/[...nextauth]";
import { fetchCalendar, fetchRiders } from "../../../store/Giro/official";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const session = await getServerSession(req, res, authOptions);
  if (!session) return res.status(401).end("Not logged in");
  if (!session.user.admin) return res.status(403).end("Not an admin");
  if (req.method !== "GET") return res.status(405).end("Method not allowed");

  const year = req.query.year;
  if (
    typeof year !== "string" ||
    !/^\d{4}$/.test(year) ||
    Number(year) < 1900
  ) {
    return res.status(400).end("Invalid Giro year");
  }
  try {
    await fetchCalendar(Number(year));
    const riders = await fetchRiders();
    return res.status(200).json(riders);
  } catch (error) {
    console.error("Could not load Giro riders:", error);
    return res.status(502).end("Could not load riders for this Giro edition");
  }
}
