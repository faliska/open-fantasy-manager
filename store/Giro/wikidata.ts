import type { Placing } from "./official";

function normalizedName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export async function compareWikidata(
  race: string,
  stage: number,
  official: Placing[],
): Promise<void> {
  if (!/^Q[1-9]\d*$/.test(race)) throw new Error("Invalid Wikidata race ID");
  const query = `SELECT ?rank ?riderLabel WHERE {
    ?stage wdt:P361 wd:${race}; wdt:P1545 "${stage}"; p:P2417 ?result.
    ?result ps:P2417 ?rider; pq:P1352 ?rank.
    FILTER(?rank <= 10)
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,it". }
  } ORDER BY ?rank`;
  const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/sparql-results+json",
      "User-Agent": "OpenFantasyManager/1.0 (Giro reference plugin)",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Wikidata returned ${response.status}`);
  const body: unknown = await response.json();
  const rows = (
    body as {
      results?: {
        bindings?: Array<{
          rank?: { value?: string };
          riderLabel?: { value?: string };
        }>;
      };
    }
  )?.results?.bindings;
  if (!Array.isArray(rows) || rows.length === 0) {
    console.warn(`Giro stage ${stage}: Wikidata has no comparison data`);
    return;
  }
  let matches = 0;
  let differences = 0;
  for (const row of rows) {
    const rank = Number(row.rank?.value);
    const officialRider = official.find((entry) => entry.rank === rank);
    const label = row.riderLabel?.value;
    if (!officialRider || !label || /^Q[1-9]\d*$/.test(label)) continue;
    if (normalizedName(officialRider.name) !== normalizedName(label)) {
      differences++;
      console.warn(
        `Giro stage ${stage}: source names differ at position ${rank}: official "${officialRider.name}", Wikidata "${label}"`,
      );
    } else {
      matches++;
    }
  }
  console.log(
    `Giro stage ${stage}: Wikidata comparison: ${matches} matching, ${differences} different, ${10 - matches - differences} unavailable`,
  );
}
