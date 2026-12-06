import type { ParticipantScore } from "./winnerPredictions";

export function rankingPredictionPoints(
  picks: string[],
  participants: ParticipantScore[],
  pointsPerPosition: number,
): number {
  const sorted = participants
    .filter(
      (participant): participant is ParticipantScore & { teamScore: number } =>
        participant.teamScore !== null &&
        Number.isFinite(participant.teamScore),
    )
    .sort((a, b) => b.teamScore - a.teamScore);
  let points = 0;
  for (let start = 0; start < sorted.length; ) {
    let end = start + 1;
    while (
      end < sorted.length &&
      sorted[end].teamScore === sorted[start].teamScore
    ) {
      end++;
    }
    const tied = new Set(sorted.slice(start, end).map((entry) => entry.club));
    for (
      let position = start;
      position < Math.min(end, picks.length);
      position++
    ) {
      if (tied.has(picks[position])) points += pointsPerPosition;
    }
    start = end;
  }
  return points;
}

export function parseRankingPick(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      Array.isArray(parsed) &&
      parsed.every((entry) => typeof entry === "string" && entry.length > 0) &&
      new Set(parsed).size === parsed.length
    ) {
      return parsed;
    }
  } catch {
    // Invalid stored data cannot score points.
  }
  return [];
}
