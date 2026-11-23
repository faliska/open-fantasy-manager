// Phase 5 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and football-audit.md).
//
// Predictions are the most narrowly football-shaped feature in the codebase:
// every prediction today is a "home score - away score" guess for a
// two-sided match. This module introduces the extension point a league uses
// to select its prediction OUTCOME TYPE, so that non-2-sided-match
// competitions (a single race winner, a tournament bracket winner, a full
// ranking/order of finish) can eventually plug in their own outcome shape,
// storage, and scoring without every league being forced into home/away.
//
// Scope of this phase: "score" (the existing home/away logic) and "winner"
// (a single winner pick, scored against the participant with the highest
// event score — see Modules/winnerPredictions.ts) are implemented
// end-to-end. "ranking" (a full order/finish) is declared here as a known
// future value but is NOT yet implemented; leagues configured with it score
// 0 until a reference plugin needs it.
export type PredictionType = "score" | "winner" | "ranking";

// For the "winner" prediction type, decides what a pick means and when it is
// scored. "event": pick the winner of every event/round, scored per event.
// "overall": pick a single overall/season winner once, scored only once the
// whole competition has concluded. See migration 0001-0026-0000.ts.
export type WinnerScope = "event" | "overall";

// Every league created before Phase 6 (and every league that doesn't set this
// explicitly) uses the per-event scope.
export const defaultWinnerScope: WinnerScope = "event";

const knownWinnerScopes: WinnerScope[] = ["event", "overall"];

// Every league created before this phase (and every league that doesn't set
// this explicitly) keeps using the existing home/away score behavior.
export const defaultPredictionType: PredictionType = "score";

const knownPredictionTypes: PredictionType[] = ["score", "winner", "ranking"];

/**
 * Parses/validates a league's configured prediction outcome type, falling
 * back to the default ("score") for unset or unrecognized values so that
 * existing leagues and any not-yet-implemented type both degrade safely
 * instead of crashing.
 *
 * @param {string | null | undefined} predictionType - The raw `leagueSettings.predictionType` value.
 * @return {PredictionType} The resolved prediction type.
 */
export function parsePredictionType(
  predictionType: string | null | undefined,
): PredictionType {
  if (
    predictionType &&
    (knownPredictionTypes as string[]).includes(predictionType)
  ) {
    return predictionType as PredictionType;
  }
  return defaultPredictionType;
}

/**
 * Parses/validates a league's configured winner scope, falling back to the
 * default ("event") for unset or unrecognized values.
 *
 * @param {string | null | undefined} winnerScope - The raw `leagueSettings.winnerScope` value.
 * @return {WinnerScope} The resolved winner scope.
 */
export function parseWinnerScope(
  winnerScope: string | null | undefined,
): WinnerScope {
  if (winnerScope && (knownWinnerScopes as string[]).includes(winnerScope)) {
    return winnerScope as WinnerScope;
  }
  return defaultWinnerScope;
}

/**
 * Whether a prediction type has an actual scoring/storage implementation
 * today. "score" (home/away) and "winner" (single winner pick) do;
 * "ranking" is a reserved name for a future reference plugin to implement.
 *
 * @param {PredictionType} predictionType - The prediction type to check.
 * @return {boolean} True if fully implemented.
 */
export function isImplementedPredictionType(
  predictionType: PredictionType,
): boolean {
  return predictionType === "score" || predictionType === "winner";
}
