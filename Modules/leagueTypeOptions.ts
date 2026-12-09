import { Kysely } from "kysely";
import type { DB } from "../types/db";
import { RosterSlot, validRosterSlots } from "./rosterSlots";

export interface LeagueTypeOption {
  name: string;
  rosterSlots: RosterSlot[] | null;
}

export function rosterSnapshotKey(name: string): string {
  return `rosterSnapshot${name}`;
}

export async function getLeagueTypeOption(
  db: Kysely<DB>,
  name: string,
): Promise<LeagueTypeOption | null> {
  const plugin = await db
    .selectFrom("plugins")
    .select(["url", "version"])
    .where("name", "=", name)
    .where("enabled", "=", 1)
    .executeTakeFirst();
  if (!plugin) return null;
  const [snapshot, locked] = await Promise.all([
    db
      .selectFrom("data")
      .select("value2")
      .where("value1", "=", rosterSnapshotKey(name))
      .executeTakeFirst(),
    db
      .selectFrom("data")
      .select("value1")
      .where("value1", "=", `locked${name}`)
      .executeTakeFirst(),
  ]);
  if (!snapshot || locked) return { name, rosterSlots: null };
  try {
    const data: unknown = JSON.parse(snapshot.value2);
    if (data && typeof data === "object") {
      const parsed = data as {
        url?: unknown;
        version?: unknown;
        slots?: unknown;
      };
      if (
        parsed.url === plugin.url &&
        parsed.version === plugin.version &&
        validRosterSlots(parsed.slots)
      ) {
        return { name, rosterSlots: parsed.slots };
      }
    }
  } catch {
    // Ignore invalid or incomplete snapshots.
  }
  return { name, rosterSlots: null };
}

export async function getLeagueTypeOptions(
  db: Kysely<DB>,
): Promise<LeagueTypeOption[]> {
  const plugins = await db
    .selectFrom("plugins")
    .select("name")
    .where("enabled", "=", 1)
    .where("name", "is not", null)
    .execute();
  const options = await Promise.all(
    plugins
      .filter((plugin): plugin is { name: string } => !!plugin.name)
      .map((plugin) => getLeagueTypeOption(db, plugin.name)),
  );
  return options.filter(
    (option): option is LeagueTypeOption => option !== null,
  );
}
