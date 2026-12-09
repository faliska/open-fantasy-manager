// Phase 6 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and football-audit.md).
//
// Eurovision reference plugin — the first plugin that exercises the
// generalized (non-football) model end to end:
//
//   * PARTICIPANTS are countries/acts, exposed as `clubs`. They have NO
//     `opponent` and NO `home` side (relies on migration 0001-0024-0000.ts,
//     which relaxed those NOT NULL constraints), because an act does not play
//     against another act.
//   * The scored EVENT is the single voting night, expressed with the generic
//     `gameStart` / `gameEnd` window. `teamScore` is the country's point total
//     for that night — there is no `opponentScore`.
//   * The draftable entities are the acts, exposed as `players`, one per
//     country. Their `position` is a pre-show odds TIER, not a football
//     position. The tiers are declared as this league type's `rosterSlots` so
//     the squad-building loop ("pick one favorite + one contender + one
//     darkhorse") validates against them.
//   * The plugin declares `predictionType: "winner"` so the league is
//     configured for a single-winner pick rather than a home/away score.
//
// The data is a static illustrative snapshot (see ./data.ts); a live plugin
// would fetch current entries/results instead, returning the same shape.

import dataGetter, { clubs, players } from "#type/data";
import { entries, Tier } from "./data";

// The roster slots this competition draws its squad from. Declaring them here
// (returned in the plugin's settings object) is what lets the engine store
// them in leagueSettings.rosterSlots for every Eurovision league, replacing
// the football gk/def/mid/att default.
const rosterSlots: { key: Tier; label: string }[] = [
  { key: "favorite", label: "Favorite" },
  { key: "contender", label: "Contender" },
  { key: "darkhorse", label: "Dark Horse" },
];

// Budget cost per tier (in the same value units football plugins use): the
// stronger the pre-show odds, the more expensive the act.
const tierValue: Record<Tier, number> = {
  favorite: 12000000,
  contender: 8000000,
  darkhorse: 5000000,
};

const Main: dataGetter = async function () {
  const nowTime = Math.floor(Date.now() / 1000);

  // A live plugin would read the real show time; the static snapshot anchors
  // the voting night two days out so the squad-building loop is playable (the
  // transfer window is open until the show starts, then it locks).
  const gameStart = nowTime + 60 * 60 * 24 * 2;
  const gameEnd = gameStart + 60 * 60 * 4; // The show + voting lasts ~4h.
  const transferOpen = nowTime < gameStart;
  const countdown = transferOpen ? gameStart - nowTime : 0;

  // Participants: one country per entry. No opponent, no home side — this is
  // the whole point of the Eurovision reference plugin.
  const clubsData: clubs[] = entries.map((entry) => ({
    club: entry.countryCode,
    fullName: `${entry.country} — ${entry.artist}`,
    gameStart,
    gameEnd,
    teamScore: entry.points,
    league: "Eurovision",
  }));

  // Draftable acts: one per country, tagged with its odds tier as `position`.
  const playersData: players[] = entries.map((entry) => ({
    uid: entry.countryCode,
    name: `${entry.artist} — ${entry.song}`,
    club: entry.countryCode,
    pictureUrl: "",
    height: 0,
    width: 0,
    value: tierValue[entry.tier],
    position: entry.tier,
    forecast: "a",
    total_points: entry.points,
    average_points: entry.points,
    last_match: entry.points,
    exists: true,
  }));

  return [
    transferOpen,
    countdown,
    playersData,
    clubsData,
    {
      update_points_after_game_end: true,
      rosterSlots,
      predictionType: "winner",
      seasonID: "2024",
    },
  ];
};

export default Main;
