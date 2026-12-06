// Phase 2 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and football-audit.md).
//
// Centralizes the notion of "which positions are valid for this league"
// instead of leaving `["gk", "def", "mid", "att"]` hard-coded in every
// consumer. A league's roster slots are stored as JSON in
// `leagueSettings.rosterSlots`; this module is the single place that parses
// and validates that value.
//
// Phase 3 additionally centralizes "formation" (now called a roster
// requirement): how many players are needed per slot, replacing the
// positional `[gk, def, mid, att]` tuple with a slot-keyed record so
// `squad.tsx`, `calcPoints.ts`'s `top11()`, and the squad API don't need to
// assume a fixed 4-slot order.

export interface RosterSlot {
  // The value stored in the `position` column for players in this slot.
  key: string;
  // A human readable label, used as the translation key in the UI.
  label: string;
}

// The historic football default, kept so existing leagues created before
// this migration (or leagues that don't set rosterSlots for any reason)
// keep behaving exactly as before.
export const defaultRosterSlots: RosterSlot[] = [
  { key: "gk", label: "Goalkeeper" },
  { key: "def", label: "Defender" },
  { key: "mid", label: "Midfielder" },
  { key: "att", label: "Attacker" },
];

// The sentinel position meaning "not in the starting lineup". This is not
// part of `rosterSlots` since every league has it implicitly.
export const BENCH_POSITION = "bench";

export function validRosterSlots(value: unknown): value is RosterSlot[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  const keys = new Set<string>();
  for (const slot of value) {
    if (
      !slot ||
      typeof slot.key !== "string" ||
      !slot.key.trim() ||
      slot.key === BENCH_POSITION ||
      slot.key === "__proto__" ||
      typeof slot.label !== "string" ||
      !slot.label.trim() ||
      keys.has(slot.key)
    )
      return false;
    keys.add(slot.key);
  }
  return true;
}

/**
 * Parses the `rosterSlots` JSON column of a league's settings, falling back
 * to the football default if the value is missing or malformed.
 *
 * @param {string | null | undefined} rosterSlots - The raw `leagueSettings.rosterSlots` value.
 * @return {RosterSlot[]} The parsed roster slots for the league.
 */
export function parseRosterSlots(
  rosterSlots: string | null | undefined,
): RosterSlot[] {
  if (!rosterSlots) return defaultRosterSlots;
  try {
    const parsed = JSON.parse(rosterSlots);
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every(
        (slot) =>
          slot &&
          typeof slot.key === "string" &&
          typeof slot.label === "string",
      )
    ) {
      return parsed;
    }
  } catch {
    // Falls through to the default below on invalid JSON.
  }
  return defaultRosterSlots;
}

/**
 * Checks whether a position string is valid for a league, i.e. it is either
 * the bench sentinel or one of the league's configured roster slot keys.
 *
 * @param {string} position - The position to validate.
 * @param {RosterSlot[]} rosterSlots - The league's parsed roster slots.
 * @return {boolean} True if the position is valid for the league.
 */
export function isValidPosition(
  position: string,
  rosterSlots: RosterSlot[],
): boolean {
  return (
    position === BENCH_POSITION ||
    rosterSlots.some((slot) => slot.key === position)
  );
}

// A "roster requirement": how many players are needed in each non-bench
// slot, keyed by `RosterSlot.key` (e.g. `{ gk: 1, def: 4, mid: 4, att: 2 }`).
// This replaces the old positional `[gk, def, mid, att]` formation tuple so
// that leagues aren't limited to exactly 4 slots in a fixed order.
export type Formation = Record<string, number>;

export interface FormationRules {
  total: number;
  slots: Record<string, { min: number; max: number }>;
  defaultFormation: Formation;
}

export function validFormationRules(
  value: unknown,
  rosterSlots: RosterSlot[],
): value is FormationRules {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rules = value as FormationRules;
  const keys = rosterSlots.map((slot) => slot.key);
  if (
    !keys.length ||
    new Set(keys).size !== keys.length ||
    keys.some((key) => !key || ["bench", "__proto__"].includes(key)) ||
    !Number.isSafeInteger(rules.total) ||
    rules.total < 1 ||
    !rules.slots ||
    typeof rules.slots !== "object" ||
    Array.isArray(rules.slots) ||
    Object.keys(rules.slots).length !== keys.length
  )
    return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(rules.slots, key)) return false;
    const range = rules.slots[key];
    if (
      !range ||
      !Number.isSafeInteger(range.min) ||
      !Number.isSafeInteger(range.max) ||
      range.min < 0 ||
      range.max < range.min
    ) {
      return false;
    }
  }
  return validFormation(rules.defaultFormation, rules, rosterSlots);
}

export function validFormation(
  formation: unknown,
  rules: FormationRules,
  rosterSlots: RosterSlot[],
): formation is Formation {
  if (!formation || typeof formation !== "object" || Array.isArray(formation))
    return false;
  const counts = formation as Formation;
  if (Object.keys(counts).length !== rosterSlots.length) return false;
  let total = 0;
  for (const { key } of rosterSlots) {
    const count = counts[key];
    const range = rules.slots[key];
    if (
      !Object.prototype.hasOwnProperty.call(counts, key) ||
      !range ||
      !Number.isSafeInteger(count) ||
      count < range.min ||
      count > range.max
    )
      return false;
    total += count;
  }
  return total === rules.total;
}

export function parseFormationRules(
  value: string | null | undefined,
  slots: RosterSlot[],
): FormationRules | null {
  if (!value) return null;
  try {
    const rules: unknown = JSON.parse(value);
    return validFormationRules(rules, slots) ? rules : null;
  } catch {
    return null;
  }
}

export function isFootballSlots(slots: RosterSlot[]): boolean {
  const keys = new Set(slots.map((slot) => slot.key));
  return (
    slots.length === 4 &&
    ["gk", "def", "mid", "att"].every((key) => keys.has(key))
  );
}

/**
 * Parses a league user's stored `formation` value into a slot-keyed
 * `Formation`. Supports both the legacy positional array format (e.g.
 * `[1,4,4,2]`, aligned to `rosterSlots` order) used by leagues created
 * before roster slots became configurable, and the new slot-keyed object
 * format (e.g. `{"gk":1,"def":4,"mid":4,"att":2}`).
 *
 * @param {string | null | undefined} formation - The raw `leagueUsers.formation` value.
 * @param {RosterSlot[]} rosterSlots - The league's parsed roster slots.
 * @return {Formation} The formation as a slot-keyed record.
 */
export function parseFormation(
  formation: string | null | undefined,
  rosterSlots: RosterSlot[],
): Formation {
  if (!formation) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(formation);
  } catch {
    return {};
  }
  const result: Formation = {};
  if (Array.isArray(parsed)) {
    // Legacy format: a positional tuple aligned to rosterSlots order.
    rosterSlots.forEach((slot, i) => {
      if (typeof parsed[i] === "number") result[slot.key] = parsed[i];
    });
  } else if (parsed && typeof parsed === "object") {
    for (const slot of rosterSlots) {
      const value = (parsed as Record<string, unknown>)[slot.key];
      if (typeof value === "number") result[slot.key] = value;
    }
  }
  return result;
}

/**
 * Checks whether two formations require the exact same count for every
 * slot key present in either of them.
 *
 * @param {Formation} a - The first formation.
 * @param {Formation} b - The second formation.
 * @return {boolean} True if both formations are equivalent.
 */
export function formationsEqual(a: Formation, b: Formation): boolean {
  const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
  for (const key of keys) {
    if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  }
  return true;
}

// The historic football tactical formations (goalkeeper is always fixed at
// 1; defenders/midfielders/attackers vary). Kept as-is for backward
// compatibility with existing football leagues; represented as slot-keyed
// objects instead of positional tuples so the rest of the app doesn't need
// to know the gk/def/mid/att ordering.
export const footballValidFormations: Formation[] = [
  [1, 3, 5, 2],
  [1, 3, 4, 3],
  [1, 4, 4, 2],
  [1, 4, 3, 3],
  [1, 4, 5, 1],
  [1, 5, 3, 2],
  [1, 5, 4, 1],
].map(([gk, def, mid, att]) => ({ gk, def, mid, att }));
