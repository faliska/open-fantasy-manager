import Giro from "./index";
import {
  fetchCalendar,
  fetchPlacings,
  fetchRiders,
  parseCalendar,
  parsePlacings,
  parseRiders,
  parseTeamUrls,
  parseWithdrawals,
} from "./official";
import { compareWikidata } from "./wikidata";
import type { clubs, players } from "../../types/data";
import fs from "fs";
import path from "path";
import manifest from "./Giro.json";
import { compareSemanticVersions } from "../../Modules/semantic";
import { version } from "../../package.json";

jest.mock("./official", () => ({
  ...jest.requireActual("./official"),
  fetchCalendar: jest.fn(),
  fetchPlacings: jest.fn(),
  fetchRiders: jest.fn(),
}));
jest.mock("./wikidata", () => ({ compareWikidata: jest.fn() }));

describe("Giro publication manifest", () => {
  it("requires the compatible app version and includes its local dependencies", () => {
    expect(compareSemanticVersions(manifest.min_version, "1.23.0")).toBe(-1);
    expect(compareSemanticVersions(manifest.min_version, version)).not.toBe(-1);
    const base =
      "https://raw.githubusercontent.com/faliska/open-fantasy-manager/stable/store/Giro/";
    expect(manifest.files).toEqual(
      expect.arrayContaining(
        ["index.ts", "official.ts", "wikidata.ts"].map((file) => base + file),
      ),
    );
    for (const url of manifest.files) {
      expect(url.startsWith(base)).toBe(true);
      expect(fs.existsSync(path.join(__dirname, url.slice(base.length)))).toBe(
        true,
      );
    }
  });
});

describe("Giro official source parsers", () => {
  const calendar = Array.from(
    { length: 21 },
    (_, i) =>
      `<div class="stage-item" data-stage="${i + 1}"><span class="label-4">${String(i + 1).padStart(2, "0")}/05/2026</span></div>`,
  ).join("");

  it("reads a complete dated calendar and rejects stale or invalid editions", () => {
    expect(parseCalendar(calendar, 2026)).toHaveLength(21);
    expect(() => parseCalendar(calendar, 2027)).toThrow();
    expect(() =>
      parseCalendar(calendar.replace("21/05/2026", "31/02/2026"), 2026),
    ).toThrow();
    expect(() =>
      parseCalendar(
        calendar.replace('data-stage="21"', 'data-stage="20"'),
        2026,
      ),
    ).toThrow();
  });

  it("reads only official team and rider links", () => {
    expect(
      parseTeamUrls(
        '<div class="wrapper-list-squadre"><a class="single-squadra" href="/en/squadre/a/"></a><a class="single-squadra" href="/en/squadre/b/"></a></div>',
      ),
    ).toHaveLength(2);
    expect(
      parseRiders(
        '<div class="rider-item"><img alt="Example Rider"><a href="/en/atleti/example-rider/"></a></div>',
      ),
    ).toEqual([{ id: "example-rider", name: "Example Rider" }]);
    expect(() =>
      parseRiders(
        '<div class="rider-item"><img alt="Example"><a href="https://elsewhere.test/en/atleti/a/"></a></div>',
      ),
    ).toThrow();
  });

  it("requires a sufficiently complete and ordered stage classification", () => {
    const rows = Array.from(
      { length: 12 },
      (_, i) =>
        `<div class="line-table"><span class="position">${i + 1}</span><a href="/en/atleti/rider-${i + 1}/"><span class="name">Rider</span><span class="surname">${i + 1}</span></a></div>`,
    ).join("");
    const html = `<div class="stage-item is-active" data-stage="1"></div><div data-category="tab-classifica-ORARR">${rows}</div>`;
    const ids = new Set(Array.from({ length: 12 }, (_, i) => `rider-${i + 1}`));
    expect(parsePlacings(html, 10, 1, ids)).toHaveLength(10);
    expect(() => parsePlacings(html, 10, 2, ids)).toThrow();
    expect(() => parsePlacings(html, 13, 1, ids)).toThrow();
    expect(() =>
      parsePlacings(
        html.replace('class="position">2', 'class="position">3'),
        10,
        1,
        ids,
      ),
    ).toThrow();
    expect(() =>
      parsePlacings(
        html.replace("/atleti/rider-11/", "/atleti/rider-1/"),
        10,
        1,
        ids,
      ),
    ).toThrow();
    expect(() =>
      parsePlacings(
        html.replace("/atleti/rider-12/", "/atleti/unknown/"),
        10,
        1,
        ids,
      ),
    ).toThrow();
    expect(() =>
      parsePlacings(
        html.replace('class="position">12', 'class="position">99'),
        10,
        1,
        ids,
      ),
    ).toThrow();
    expect(() =>
      parsePlacings(
        `${html}<div data-category="tab-classifica-ORARR"></div>`,
        10,
        1,
        ids,
      ),
    ).toThrow();
  });

  it("rejects unavailable or non-HTML pages and does not follow redirects", async () => {
    const actual =
      jest.requireActual<typeof import("./official")>("./official");
    const fetchSpy = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(calendar, { headers: { "content-type": "text/html" } }),
      )
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(
        new Response("{}", { headers: { "content-type": "application/json" } }),
      )
      .mockRejectedValueOnce(new Error("network unavailable"));
    try {
      expect(await actual.fetchCalendar(2026)).toHaveLength(21);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          redirect: "error",
          signal: expect.any(AbortSignal),
        }),
      );
      await expect(actual.fetchCalendar(2026)).rejects.toThrow("503");
      await expect(actual.fetchCalendar(2026)).rejects.toThrow("content type");
      await expect(actual.fetchCalendar(2026)).rejects.toThrow(
        "network unavailable",
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("only marks explicitly listed withdrawals and rejects inconsistent rows", () => {
    const finishers = `<div data-category="tab-classifica-ORARR"><div class="line-table"><a href="/en/atleti/a/"></a></div></div>`;
    const withdrawn = `<div data-category="tab-ritirati-tappa"><div class="line-table"><a href="/en/atleti/b/"></a></div></div>`;
    const ids = new Set(["a", "b"]);
    expect(parseWithdrawals(finishers, ids)).toEqual([]);
    expect(parseWithdrawals(finishers + withdrawn, ids)).toEqual(["b"]);
    expect(() =>
      parseWithdrawals(finishers + withdrawn.replace("/b/", "/a/"), ids),
    ).toThrow();
    expect(() =>
      parseWithdrawals(finishers + withdrawn.replace("/b/", "/c/"), ids),
    ).toThrow();
    expect(() =>
      parseWithdrawals(finishers + withdrawn + withdrawn, ids),
    ).toThrow();
  });
});

describe("Wikidata comparison", () => {
  it("reports matching, different and unresolved names without altering results", async () => {
    const fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          results: {
            bindings: [
              { rank: { value: "1" }, riderLabel: { value: "Rider One" } },
              { rank: { value: "2" }, riderLabel: { value: "Another Name" } },
              { rank: { value: "3" }, riderLabel: { value: "Q123" } },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const actual =
        jest.requireActual<typeof import("./wikidata")>("./wikidata");
      await actual.compareWikidata("Q123", 1, [
        { id: "one", name: "Rider ONE", rank: 1 },
        { id: "two", name: "Rider TWO", rank: 2 },
        { id: "three", name: "Rider THREE", rank: 3 },
      ]);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("1 matching, 1 different, 8 unavailable"),
      );
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
      log.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("Giro stage progression", () => {
  const start = Date.UTC(2026, 4, 1) / 1000;
  const riders = Array.from({ length: 11 }, (_, i) => ({
    id: `rider-${i + 1}`,
    name: `Rider ${i + 1}`,
  }));
  const stages = Array.from({ length: 21 }, (_, i) => ({
    number: i + 1,
    start: start + i * 86400,
  }));
  const settings = {
    year: "2026",
    roles: JSON.stringify(
      Object.fromEntries(
        riders.map((rider, i) => [
          rider.id,
          ["gc", "sprinter", "climber"][i % 3],
        ]),
      ),
    ),
    wikidataRace: "Q123",
  };
  const context = (
    players: players[] = [],
    clubs: clubs[] = [],
    transferOpen = true,
  ) => ({
    players,
    clubs,
    transferOpen,
    timestamp: 0,
  });
  let clock: jest.SpyInstance;
  beforeAll(() => {
    jest.mocked(fetchCalendar).mockResolvedValue(stages);
    jest.mocked(fetchRiders).mockResolvedValue(riders);
    jest.mocked(fetchPlacings).mockResolvedValue({
      placings: riders
        .slice(0, 10)
        .map((rider, i) => ({ ...rider, rank: i + 1 })),
      withdrawals: [],
    });
    clock = jest.spyOn(Date, "now");
  });
  afterAll(() => clock.mockRestore());
  beforeEach(() => {
    clock.mockReturnValue((start - 3600) * 1000);
    jest.mocked(fetchPlacings).mockClear();
    jest.mocked(compareWikidata).mockClear();
  });
  it("exposes a draftable roster before the stage with no premature scores", async () => {
    const [open, countdown, players, clubs, config] = await Giro(
      settings,
      context(),
    );
    expect(open).toBe(true);
    expect(countdown).toBe(3600);
    expect(players.map((player) => player.position)).toContain("climber");
    expect(players.every((player) => player.last_match === undefined)).toBe(
      true,
    );
    expect(
      clubs.every(
        (club) => club.opponent === undefined && club.teamScore === undefined,
      ),
    ).toBe(true);
    expect(config).toMatchObject({
      seasonID: "giro-2026",
      predictionType: "winner",
      winnerScope: "event",
    });
    expect(fetchPlacings).not.toHaveBeenCalled();
  });
  it("rejects unassigned riders rather than silently dropping them", async () => {
    await expect(Giro({ ...settings, roles: "{}" }, context())).rejects.toThrow(
      "missing or invalid role",
    );
  });
  it("scores only after the cutoff, compares Wikidata, and advances after persistence", async () => {
    clock.mockReturnValue((start + 20 * 3600) * 1000);
    const previous: clubs[] = [
      {
        league: "Giro",
        club: "giro-rider-1",
        gameStart: start,
        gameEnd: start + 20 * 3600,
      },
    ];
    const [open, , players, clubs] = await Giro(
      settings,
      context([], previous, false),
    );
    expect(open).toBe(false);
    expect(players.slice(0, 3).map((player) => player.last_match)).toEqual([
      25, 18, 15,
    ]);
    expect(clubs[0].teamScore).toBe(25);
    expect(fetchPlacings).toHaveBeenCalledWith(
      1,
      2026,
      9,
      new Set(riders.map((rider) => rider.id)),
    );
    expect(compareWikidata).toHaveBeenCalledTimes(1);
    const [nextOpen, , nextPlayers, nextClubs] = await Giro(
      settings,
      context(players, clubs, false),
    );
    expect(nextOpen).toBe(true);
    expect(nextClubs[0].gameStart).toBe(stages[1].start);
    expect(nextPlayers[0].last_match).toBeUndefined();
  });
  it("does not advance if the result is unavailable or the next deadline was missed", async () => {
    clock.mockReturnValue((start + 20 * 3600) * 1000);
    const previous: clubs[] = [
      {
        league: "Giro",
        club: "giro-rider-1",
        gameStart: start,
        gameEnd: start + 20 * 3600,
        teamScore: 25,
      },
    ];
    jest.mocked(fetchPlacings).mockRejectedValueOnce(new Error("incomplete"));
    await expect(Giro(settings, context([], previous, false))).rejects.toThrow(
      "incomplete",
    );
    clock.mockReturnValue(stages[1].start * 1000);
    const completed = [{ uid: "giro-rider-1", last_match: 25 }] as players[];
    await expect(
      Giro(settings, context(completed, previous, false)),
    ).rejects.toThrow("missed the next stage");
  });

  it("does not request the startlist when the calendar edition is invalid", async () => {
    jest.mocked(fetchRiders).mockClear();
    jest
      .mocked(fetchCalendar)
      .mockRejectedValueOnce(new Error("wrong edition"));
    await expect(
      Giro({ ...settings, year: "2027" }, context()),
    ).rejects.toThrow("wrong edition");
    expect(fetchRiders).not.toHaveBeenCalled();
  });

  it("preserves confirmed withdrawals when the next stage opens", async () => {
    clock.mockReturnValue((start + 20 * 3600) * 1000);
    jest.mocked(fetchPlacings).mockResolvedValueOnce({
      placings: riders
        .slice(0, 10)
        .map((rider, i) => ({ ...rider, rank: i + 1 })),
      withdrawals: [riders[10].id],
    });
    const previous: clubs[] = [
      {
        league: "Giro",
        club: "giro-rider-1",
        gameStart: start,
        gameEnd: start + 20 * 3600,
      },
    ];
    const [, , scoredPlayers, scoredClubs, config] = await Giro(
      settings,
      context([], previous, false),
    );
    expect(scoredPlayers[10].forecast).toBe("m");
    expect(config?.blockUnavailablePurchases).toBe(true);
    const [, , nextPlayers] = await Giro(
      settings,
      context(scoredPlayers, scoredClubs, false),
    );
    expect(nextPlayers[10].forecast).toBe("m");
  });
});
