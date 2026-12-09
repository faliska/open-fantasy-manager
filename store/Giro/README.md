# Giro reference plugin

This local reference plugin uses the official Giro d'Italia team and stage
classification pages for the current edition. It compares available stage
results with Wikidata and logs matches, name differences and missing entries.
The official result determines points; a missing or delayed Wikidata result does
not block scoring. Wikidata names can differ even for the same rider.

The official pages are not a documented open API. Their structure, availability,
reuse conditions and update timing can change. Check the organizer's current
terms before deploying. The plugin and its manifest are not yet published on
`stable` or included in the default store. The prepared manifest requires
Fantasy Manager 1.24.0 or newer; version 1.23.0 lacks the required engine
features. Its URLs will only work after the plugin files are published.

Before publication, verify the organizer's current data reuse conditions and
the compatibility of a released 1.24.0-or-newer application. Publish and
verify all three plugin files on `stable` before publishing its manifest. Only
add the manifest to the default store after checking the published URLs and
testing installation and scoring on that released application.

## Configuration

The plugin settings are strings:

- `year`: the edition's year, such as `2026`. The official calendar must match.
- `wikidataRace`: the Wikidata item for that edition, such as `Q136215113` for
  the 2026 Giro.
- `roles`: a JSON object mapping **every** rider's official URL slug to `gc`,
  `sprinter` or `climber`, for example `{"example-rider":"gc"}`. Assignments
  and values are illustrative fantasy classifications, not official roles. The
  plugin fails closed until every listed rider has a valid assignment.

When a Giro plugin is installed, an administrator can enter the year and
Wikidata ID in the plugin settings, select **Load Giro riders**, and assign a
role to each rider. The list is loaded from the official source only after its
calendar is checked against the configured year. Click **Save** to persist
the assignments. Existing assignments are retained when the list is reloaded;
missing or invalid roles must be corrected before the plugin can run.

To list the current rider slugs and names from the official site:

```sh
npx ts-node --project=tsconfig2.json -e "import {fetchRiders} from './store/Giro/official'; fetchRiders().then(r => console.log(JSON.stringify(r, null, 2)))"
```

The plugin uses a fixed cost of 1,000,000 per rider. After a validated stage
result, riders explicitly listed in the official stage withdrawal section are
marked unavailable for subsequent stages. No withdrawal is inferred from a
missing classification entry or section. Other forecasts remain unknown.
New bids and bid increases on unavailable riders are blocked, but existing
offers and squad ownership are retained, and owners may still offer them for
sale. The withdrawal section may be delayed or corrected after the plugin has
advanced; those changes are not currently applied automatically.
League administrators configure formation rules during league creation.

## Stage and scoring

The market and predictions close at 00:00 UTC on the stage date. At or after
20:00 UTC, the plugin accepts the official order only if it includes at least
75% of the listed riders. Every classification row must be ordered, unique
and match a rider on the startlist; the first ten are scored. This is a
conservative heuristic, not a guarantee of official finality. Points for
positions 1–10 are 25, 18, 15, 12, 10, 8, 6, 4, 2, 1;
other participants receive zero. Stage-winner predictions use the same result.

The next market opens only after the previous result has been stored and scored.
Missing or inconsistent source data blocks updates rather than inventing a
result. Source requests reject redirects and non-HTML responses; if the site
changes its URL or page structure, the plugin requires an update. The
classification calendar must match the configured year before the team pages
are requested. If the server misses the next stage's deadline, automatic progression
stops and requires manual recovery; retrospective corrections after a stage has
been archived are not applied automatically. Race-edition rollover also requires
manual intervention. Calendar and startlist data are cached for one hour.
