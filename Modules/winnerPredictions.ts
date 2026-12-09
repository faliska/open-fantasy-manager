// Phase 6 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and Modules/predictionTypes.ts).
//
// Pure, DB-free helpers for scoring the "winner" prediction type. A winner
// prediction is a single participant reference (stored in the `club` column
// of the prediction tables, or in the `data` table for the "overall" scope),
// so scoring is just: work out who actually won and check whether the user
// picked them. Keeping these pure makes both the per-event and the overall
// (cumulative) scope reuse the exact same logic and stay unit-testable.

export interface ParticipantScore {
  club: string;
  teamScore: number | null;
}

/**
 * Resolves all actual winners from a set of participants and their scores for
 * a scoring window (a single event for the "event" scope, or cumulative
 * totals for the "overall" scope). Participants tied at the highest score
 * are all winners. Participants with a null score are ignored, and an empty
 * array is returned when nobody has a score yet.
 *
 * @param {ParticipantScore[]} participants - The participants and their scores.
 * @return {string[]} The winning participant keys, sorted deterministically.
 */
export function resolveWinner(participants: ParticipantScore[]): string[] {
  let winners: string[] = [];
  let best = -Infinity;
  for (const participant of participants) {
    if (participant.teamScore === null || participant.teamScore === undefined) {
      continue;
    }
    if (participant.teamScore > best) {
      best = participant.teamScore;
      winners = [participant.club];
    } else if (participant.teamScore === best) {
      winners.push(participant.club);
    }
  }
  return winners.sort();
}

/**
 * Aggregates per-event participant scores into cumulative totals, used to
 * resolve the "overall" winner across a whole competition.
 *
 * @param {ParticipantScore[]} scores - Per-event participant scores (a participant may appear multiple times).
 * @return {ParticipantScore[]} One entry per participant with summed scores (null when the participant never scored).
 */
export function aggregateScores(
  scores: ParticipantScore[],
): ParticipantScore[] {
  const totals = new Map<string, number | null>();
  for (const { club, teamScore } of scores) {
    const current = totals.get(club);
    if (teamScore === null || teamScore === undefined) {
      if (current === undefined) totals.set(club, null);
      continue;
    }
    totals.set(club, (current ?? 0) + teamScore);
  }
  return Array.from(totals, ([club, teamScore]) => ({ club, teamScore }));
}

/**
 * Points awarded for a winner prediction: the league's `predictWinner`
 * setting when the user's pick matches the actual winner, otherwise 0.
 *
 * @param {string | null | undefined} pick - The participant the user picked.
 * @param {string[]} actualWinners - Participants tied for the highest score.
 * @param {{ predictWinner: number }} settings - The league scoring settings.
 * @return {number} The points earned.
 */
export function winnerPredictionPoints(
  pick: string | null | undefined,
  actualWinners: string[],
  settings: { predictWinner: number },
): number {
  if (!pick) return 0;
  return actualWinners.includes(pick) ? settings.predictWinner : 0;
}
