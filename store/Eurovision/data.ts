// Phase 6 of the "generalize the engine beyond football" effort
// (see .github/copilot-instructions.md and football-audit.md).
//
// Static, self-contained dataset for the Eurovision reference plugin. This is
// an ILLUSTRATIVE snapshot loosely based on the 2024 Grand Final — it exists
// to prove that the generalized engine can host a NON-sport competition with:
//
//   - participants that are countries/acts (not clubs playing matches),
//   - NO opponent / NO "home" side (an act doesn't play against another act),
//   - a single scored EVENT (the voting night) rather than a home/away match,
//   - draftable roster slots that are NOT the football gk/def/mid/att set
//     (here: pre-show odds tiers — favorite / contender / darkhorse),
//   - a "winner" prediction outcome type instead of a home/away score.
//
// A real, live Eurovision plugin would fetch current entries + results from an
// API instead of shipping this table; the shape returned to the engine would
// be identical. The point totals below are approximate and used only to make
// the fantasy scoring loop demonstrable; they are not authoritative results.

// The pre-show odds tier an act is seeded into. These become the league's
// roster slots (leagueSettings.rosterSlots) via the plugin's declared
// settings, so a fantasy squad is "one favorite + one contender + one
// darkhorse" instead of a football formation.
export type Tier = "favorite" | "contender" | "darkhorse";

export interface EurovisionEntry {
  countryCode: string; // Short participant id, e.g. "CHE"
  country: string; // Human readable country name
  artist: string; // The performing act
  song: string; // The competing song
  tier: Tier; // Pre-show odds tier -> roster slot
  points: number; // Total points scored on the voting night (jury + televote)
}

// Illustrative 2024 Grand Final snapshot. Tiers reflect a plausible pre-show
// seeding (the strong pre-show favorites vs. mid-pack contenders vs. long
// shots), assigned independently of the eventual points so that drafting is a
// genuine guess rather than "pick the highest number".
export const entries: EurovisionEntry[] = [
  {
    countryCode: "CHE",
    country: "Switzerland",
    artist: "Nemo",
    song: "The Code",
    tier: "favorite",
    points: 591,
  },
  {
    countryCode: "HRV",
    country: "Croatia",
    artist: "Baby Lasagna",
    song: "Rim Tim Tagi Dim",
    tier: "favorite",
    points: 547,
  },
  {
    countryCode: "UKR",
    country: "Ukraine",
    artist: "Alyona Alyona & Jerry Heil",
    song: "Teresa & Maria",
    tier: "contender",
    points: 453,
  },
  {
    countryCode: "FRA",
    country: "France",
    artist: "Slimane",
    song: "Mon amour",
    tier: "favorite",
    points: 445,
  },
  {
    countryCode: "ISR",
    country: "Israel",
    artist: "Eden Golan",
    song: "Hurricane",
    tier: "contender",
    points: 375,
  },
  {
    countryCode: "IRL",
    country: "Ireland",
    artist: "Bambie Thug",
    song: "Doomsday Blue",
    tier: "contender",
    points: 278,
  },
  {
    countryCode: "ITA",
    country: "Italy",
    artist: "Angelina Mango",
    song: "La noia",
    tier: "favorite",
    points: 268,
  },
  {
    countryCode: "ARM",
    country: "Armenia",
    artist: "Ladaniva",
    song: "Jako",
    tier: "darkhorse",
    points: 183,
  },
  {
    countryCode: "SWE",
    country: "Sweden",
    artist: "Marcus & Martinus",
    song: "Unforgettable",
    tier: "contender",
    points: 174,
  },
  {
    countryCode: "PRT",
    country: "Portugal",
    artist: "Iolanda",
    song: "Grito",
    tier: "darkhorse",
    points: 152,
  },
  {
    countryCode: "GRC",
    country: "Greece",
    artist: "Marina Satti",
    song: "Zari",
    tier: "contender",
    points: 126,
  },
  {
    countryCode: "DEU",
    country: "Germany",
    artist: "Isaak",
    song: "Always on the Run",
    tier: "darkhorse",
    points: 117,
  },
  {
    countryCode: "LUX",
    country: "Luxembourg",
    artist: "Tali",
    song: "Fighter",
    tier: "darkhorse",
    points: 103,
  },
  {
    countryCode: "LTU",
    country: "Lithuania",
    artist: "Silvester Belt",
    song: "Luktelk",
    tier: "darkhorse",
    points: 90,
  },
  {
    countryCode: "GBR",
    country: "United Kingdom",
    artist: "Olly Alexander",
    song: "Dizzy",
    tier: "favorite",
    points: 46,
  },
  {
    countryCode: "ESP",
    country: "Spain",
    artist: "Nebulossa",
    song: "Zorra",
    tier: "contender",
    points: 30,
  },
  {
    countryCode: "NOR",
    country: "Norway",
    artist: "Gate",
    song: "Ulveham",
    tier: "darkhorse",
    points: 16,
  },
];
