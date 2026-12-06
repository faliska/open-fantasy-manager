import { load } from "cheerio";

const origin = "https://www.giroditalia.it";

export interface Stage {
  number: number;
  start: number;
}

export interface Rider {
  id: string;
  name: string;
}

export interface Placing {
  id: string;
  name: string;
  rank: number;
}

function riderId(href: string | undefined): string {
  const url = new URL(href ?? "", origin);
  const match = url.pathname.match(/^\/en\/atleti\/([^/]+)\/?$/);
  if (url.origin !== origin || !match) throw new Error("Invalid rider URL");
  return decodeURIComponent(match[1]);
}

export function parseCalendar(html: string, year: number): Stage[] {
  const $ = load(html);
  const stages = new Map<number, Stage>();
  $(".stage-item[data-stage]").each((_, element) => {
    const number = Number($(element).attr("data-stage"));
    const date = $(element).find(".label-4").first().text().trim();
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
    if (!match || Number(match[3]) !== year || !Number.isInteger(number))
      throw new Error("Invalid or mismatched Giro calendar");
    const start = Date.UTC(year, Number(match[2]) - 1, Number(match[1])) / 1000;
    const actual = new Date(start * 1000);
    if (
      actual.getUTCFullYear() !== year ||
      actual.getUTCMonth() !== Number(match[2]) - 1 ||
      actual.getUTCDate() !== Number(match[1])
    )
      throw new Error("Invalid stage date");
    const existing = stages.get(number);
    if (existing && existing.start !== start)
      throw new Error("Conflicting stages");
    stages.set(number, { number, start });
  });
  const sorted = Array.from(stages.values()).sort(
    (a, b) => a.number - b.number,
  );
  if (
    sorted.length !== 21 ||
    sorted.some(
      (stage, i) =>
        stage.number !== i + 1 || (i > 0 && stage.start <= sorted[i - 1].start),
    )
  )
    throw new Error("Incomplete Giro calendar");
  return sorted;
}

export function parseTeamUrls(html: string): string[] {
  const $ = load(html);
  const urls = new Set<string>();
  $(".wrapper-list-squadre a.single-squadra").each((_, element) => {
    const url = new URL($(element).attr("href") ?? "", origin);
    if (
      url.origin !== origin ||
      !/^\/en\/squadre\/[^/]+\/?$/.test(url.pathname)
    )
      throw new Error("Invalid team URL");
    urls.add(url.href);
  });
  if (urls.size < 2) throw new Error("Incomplete Giro teams");
  return Array.from(urls);
}

export function parseRiders(html: string): Rider[] {
  const $ = load(html);
  const riders = new Map<string, Rider>();
  $(".rider-item").each((_, element) => {
    const id = riderId(
      $(element).find('a[href*="/en/atleti/"]').first().attr("href"),
    );
    const name = $(element).find("img[alt]").first().attr("alt")?.trim() ?? "";
    if (!name || riders.has(id)) throw new Error("Invalid team roster");
    riders.set(id, { id, name });
  });
  if (!riders.size) throw new Error("Missing team roster");
  return Array.from(riders.values());
}

export function parsePlacings(
  html: string,
  minimumFinishers: number,
  stage: number,
): Placing[] {
  const $ = load(html);
  const selected = $(".stage-item.is-active[data-stage]");
  if (
    selected.length !== 1 ||
    Number(selected.first().attr("data-stage")) !== stage
  )
    throw new Error("Stage classification does not match the requested stage");
  const table = $('[data-category="tab-classifica-ORARR"]').first();
  if (table.find(".line-table").length < minimumFinishers)
    throw new Error("Stage classification is incomplete");
  const rows = table.find(".line-table").slice(0, 10).toArray();
  const placings = rows.map((row, i) => {
    const link = $(row).find('a[href*="/en/atleti/"]').first();
    const id = riderId(link.attr("href"));
    const name = [link.find(".name").text(), link.find(".surname").text()]
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    const rank = Number($(row).find(".position").first().text().trim());
    if (!name || rank !== i + 1) throw new Error("Incomplete stage result");
    return { id, name, rank };
  });
  if (
    placings.length !== 10 ||
    new Set(placings.map((row) => row.id)).size !== 10
  )
    throw new Error("Incomplete stage result");
  return placings;
}

async function get(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { "User-Agent": "OpenFantasyManager/1.0 (Giro reference plugin)" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Giro source returned ${response.status}`);
  return response.text();
}

export async function fetchCalendar(year: number): Promise<Stage[]> {
  return parseCalendar(await get(`${origin}/en/classifiche/di-tappa/1/`), year);
}

export async function fetchRiders(): Promise<Rider[]> {
  const teams = parseTeamUrls(await get(`${origin}/en/squadre/`));
  const all: Rider[] = [];
  for (const team of teams) {
    all.push(...parseRiders(await get(team)));
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (
    new Set(all.map((rider) => rider.id)).size !== all.length ||
    all.length < teams.length * 2
  )
    throw new Error("Incomplete or duplicate Giro startlist");
  return all;
}

export async function fetchPlacings(
  stage: number,
  year: number,
  minimumFinishers: number,
): Promise<Placing[]> {
  const html = await get(`${origin}/en/classifiche/di-tappa/${stage}/`);
  parseCalendar(html, year);
  return parsePlacings(html, minimumFinishers, stage);
}
