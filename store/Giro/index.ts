import type dataGetter from "#type/data";
import { fetchCalendar, fetchPlacings, fetchRiders } from "./official";
import type { Rider, Stage } from "./official";
import { compareWikidata } from "./wikidata";

const league = "Giro";
const slots = [
  { key: "gc", label: "General classification" },
  { key: "sprinter", label: "Sprinter" },
  { key: "climber", label: "Climber" },
];
const points = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
let cached:
  | { year: number; until: number; stages: Stage[]; riders: Rider[] }
  | undefined;

const giro: dataGetter = async (settings, past) => {
  const year = Number(settings.year);
  if (!Number.isInteger(year) || year < 1900 || year > 9999)
    throw new Error("Giro: configure the race year");
  if (!/^Q[1-9]\d*$/.test(settings.wikidataRace ?? ""))
    throw new Error("Giro: configure the Wikidata race ID");
  let roles: Record<string, unknown>;
  try {
    roles = JSON.parse(settings.roles);
    if (!roles || typeof roles !== "object" || Array.isArray(roles))
      throw new Error();
  } catch {
    throw new Error("Giro: configure rider roles as a JSON object");
  }
  if (!cached || cached.year !== year || cached.until <= Date.now() / 1000) {
    const stages = await fetchCalendar(year);
    const riders = await fetchRiders();
    cached = {
      year,
      until: Math.floor(Date.now() / 1000) + 3600,
      stages,
      riders,
    };
  }
  const now = Math.floor(Date.now() / 1000);
  const { stages, riders } = cached;
  for (const rider of riders) {
    if (!slots.some((slot) => slot.key === roles[rider.id]))
      throw new Error(`Giro: missing or invalid role for rider ${rider.id}`);
  }
  const known = past.clubs.find((club) => club.league === league);
  const prior = known
    ? stages.find((stage) => stage.start === known.gameStart)
    : undefined;
  if (known && !prior)
    throw new Error("Giro: previous event is not in this calendar");
  let stage = prior ?? stages.find((item) => item.start + 86400 > now);
  if (!stage) throw new Error("Giro: race has already finished");
  let results:
    | Awaited<ReturnType<typeof fetchPlacings>>["placings"]
    | undefined;
  const withdrawn = new Set(
    prior
      ? past.players
          .filter((player) => player.forecast === "m")
          .map((player) => player.uid)
      : [],
  );
  if (now >= stage.start + 20 * 3600) {
    const stageResult = await fetchPlacings(
      stage.number,
      year,
      Math.ceil(riders.length * 0.75),
      new Set(riders.map((rider) => rider.id)),
    );
    results = stageResult.placings;
    for (const id of stageResult.withdrawals) withdrawn.add(`giro-${id}`);
    if (
      results.some((result) => !riders.some((rider) => rider.id === result.id))
    )
      throw new Error(
        "Giro: result contains a rider absent from the startlist",
      );
    try {
      await compareWikidata(settings.wikidataRace, stage.number, results);
    } catch {
      console.warn(
        `Giro stage ${stage.number}: Wikidata comparison unavailable`,
      );
    }
    const winner = results[0];
    const scored =
      past.players.some(
        (player) =>
          player.uid === `giro-${winner.id}` && player.last_match === points[0],
      ) &&
      past.clubs.some(
        (club) =>
          club.league === league &&
          club.club === `giro-${winner.id}` &&
          club.teamScore === points[0],
      );
    if (scored && stage.number < stages.length) {
      const next = stages[stage.number];
      if (now >= next.start)
        throw new Error(
          "Giro: missed the next stage boundary; manual recovery required",
        );
      stage = next;
      results = undefined;
    }
  }
  const transferOpen = now < stage.start;
  const scores = new Map(
    results?.map((row) => [row.id, points[row.rank - 1]]) ?? [],
  );
  const players = riders.map((rider) => ({
    uid: `giro-${rider.id}`,
    club: `giro-${rider.id}`,
    name: rider.name,
    position: roles[rider.id] as string,
    pictureUrl: "",
    height: 0,
    width: 0,
    value: 1000000,
    forecast: withdrawn.has(`giro-${rider.id}`) ? "m" : "u",
    exists: true,
    ...(results ? { last_match: scores.get(rider.id) ?? 0 } : {}),
  }));
  const clubs = riders.map((rider) => ({
    club: `giro-${rider.id}`,
    fullName: rider.name,
    league,
    gameStart: stage.start,
    gameEnd: stage.start + 20 * 3600,
    ...(results ? { teamScore: scores.get(rider.id) ?? 0 } : {}),
  }));
  return [
    transferOpen,
    transferOpen
      ? stage.start - now
      : Math.max(0, stage.start + 20 * 3600 - now),
    players,
    clubs,
    {
      rosterSlots: slots,
      predictionType: "winner",
      winnerScope: "event",
      seasonID: `giro-${year}`,
      update_points_after_game_end: true,
      blockUnavailablePurchases: true,
    },
  ];
};

export default giro;
