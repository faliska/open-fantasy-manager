export interface players {
  uid: string; // This is the unique id of the player
  name: string; // This is the name of the player
  club: string; // This is the club of the player
  pictureUrl: string; // This is the url of the picture of the player // Note this is always an empty string when passed to the plugin
  height: number; // This is the height of the picture of the player
  width: number; // This is the width of the picture of the player
  value: number; // This is the value of the player
  sale_price?: number; // This is the sale price of the player
  position: string; // This is the position of the player
  forecast?: string; // This is the forecast of the player where a is attending u is unknown and m is missing
  total_points?: number; // This is the total points of the player
  average_points?: number; // This is the average points of the player per game
  last_match?: number; // This is the points in the last match of the player
  exists?: boolean; // This can be set to false to update a player that does not exist anymore
  [key: string]: unknown; // This is so the type definition will work for new versions
}

// A `clubs` entry describes a PARTICIPANT the plugin exposes for a league —
// a club, national team, country, individual athlete, driver, act,
// contestant, etc. `gameStart` / `gameEnd` are the EVENT / ROUND time window
// the participant takes part in (match, race stage, tournament round, voting
// night, heat, ...). `opponent` / `home` / `teamScore` / `opponentScore` are
// football / two-sided-match extension fields: omit `opponent` and `home`
// for individual-competitor competitions that have no natural opponent or
// "home" side.
export interface clubs {
  club: string; // This is the name of the club/participant
  fullName?: string; // This is the full name of the club/participant
  gameStart: number; // This is the start time of the event/round
  gameEnd: number; // This is the end time of the event/round
  opponent?: string; // Two-sided-match only: the name of the opponent
  teamScore?: number; // This is the score of the team
  opponentScore?: number; // Two-sided-match only: the score of the opponent
  league: string; // This is the name of the league
  home?: boolean; // Two-sided-match only: home/away. If not set it is chosen at random so that there is only one home team in a game
  future_games?: {
    gameStart: number; // This is the start time of the game
    opponent: string; // This is the name of the opponent
    home?: boolean; // This is if it is home or away, If not set it is chosen at random so that there is only one home team in a game
  }[]; // Allows specification of future games to be predicted
}

// These are the types for the data getter functions
export type result = [
  boolean,
  number,
  players[],
  clubs[],
  {
    update_points_after_game_end?: boolean; // Set this to true if you want the plugin to be able to change points even after the game has ended
    blockUnavailablePurchases?: boolean; // Block new bids for players whose forecast is "m".
    // Phase 6 (generalize the engine beyond football): a plugin may declare
    // the roster shape and prediction outcome type its competition needs, so
    // that non-football competitions (individual athletes, countries/acts,
    // drivers, ...) aren't stuck with the football bench/gk/def/mid/att slots
    // or the home/away score prediction. These are applied to every
    // leagueSettings row of this plugin's league type on update. Omit them to
    // keep the football defaults (this is why every existing plugin keeps
    // working unchanged).
    rosterSlots?: { key: string; label: string }[]; // The draftable slot types (e.g. F1 driver/constructor, tier buckets, ...)
    predictionType?: "score" | "winner" | "ranking"; // The prediction outcome type; defaults to "score" (home/away)
    winnerScope?: "event" | "overall"; // For "winner": pick per event/round ("event") or a single overall winner ("overall"); defaults to "event"
    seasonID?: string; // Stable plugin-supplied season key (e.g. "2026"); required for "overall" winner scoring
    [key: string]: unknown;
  }?, // This is an optional paramater added in 1.20.0 for settings
];
type dataGetter = (
  settings: { [key: string]: string },
  past_data: {
    players: players[];
    clubs: clubs[];
    timestamp: number;
    transferOpen: boolean; // This was added in version 1.20.0. If this is required you must set 1.20.0 as the min version.
    [key: string]: unknown;
  },
) => Promise<result>;
export default dataGetter;
