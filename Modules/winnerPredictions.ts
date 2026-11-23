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
 * Resolves the actual winner from a set of participants and their scores for
 * a scoring window (a single event for the "event" scope, or the cumulative
 * totals for the "overall" scope). The winner is the participant with the
 * highest score; ties are broken deterministically by the participant key so
 * the result is stable across recalculations. Participants with a null score
 * are ignored, and `null` is returned when nobody has a score yet (so an
 * unfinished/unscored event awards nobody).
 *
 * @param {ParticipantScore[]} participants - The participants and their scores.
 * @return {string | null} The winning participant's key, or null if undecided.
 */
export function resolveWinner(participants: ParticipantScore[]): string | null {
  let winner: string | null = null;
  let best = -Infinity;
  for (const participant of participants) {
    if (participant.teamScore === null || participant.teamScore === undefined) {
      continue;
    }
    if (
      participant.teamScore > best ||
      (participant.teamScore === best &&
        winner !== null &&
        participant.club < winner)
    ) {
      best = participant.teamScore;
      winner = participant.club;
    }
  }
  return winner;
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
 * @param {string | null} actualWinner - The participant that actually won.
 * @param {{ predictWinner: number }} settings - The league scoring settings.
 * @return {number} The points earned.
 */
export function winnerPredictionPoints(
  pick: string | null | undefined,
  actualWinner: string | null,
  settings: { predictWinner: number },
): number {
  if (!pick || !actualWinner) return 0;
  return pick === actualWinner ? settings.predictWinner : 0;
}
