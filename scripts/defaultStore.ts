import { createHash } from "crypto";
import fs from "fs/promises";
import path from "path";
import { Kysely } from "kysely";
import { DB } from "../types/db";
import { compareSemanticVersions } from "../Modules/semantic";
import bundledStore from "../store/default_store.json";

const oldBase =
  "https://raw.githubusercontent.com/Lukasdotcom/fantasy-manager/main/store/";
const newBase =
  "https://raw.githubusercontent.com/faliska/open-fantasy-manager/stable/store/";

export async function loadDefaultStore(): Promise<string[]> {
  try {
    const response = await fetch(`${newBase}default_store.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const urls: unknown = await response.json();
    if (
      !Array.isArray(urls) ||
      urls.length === 0 ||
      urls.some((url) => typeof url !== "string" || !url.startsWith(newBase))
    ) {
      throw new Error("Invalid default store");
    }
    return urls;
  } catch (error) {
    console.error(
      "Could not load the default store; using bundled store:",
      error,
    );
    return bundledStore;
  }
}

export async function migrateDefaultPlugins(
  db: Kysely<DB>,
  urls: string[],
  currentVersion: string,
  dataDir = "scripts/data",
): Promise<string[]> {
  const skipped = new Set<string>();
  for (const id of ["Bundesliga", "EPL", "WorldCup2026"]) {
    const oldUrl = `${oldBase}${id}/${id}.json`;
    const newUrl = `${newBase}${id}/${id}.json`;
    if (!urls.includes(newUrl)) continue;
    const old = await db
      .selectFrom("plugins")
      .selectAll()
      .where("url", "=", oldUrl)
      .executeTakeFirst();
    if (!old) continue;

    skipped.add(newUrl);
    const existing = await db
      .selectFrom("plugins")
      .select("url")
      .where("url", "=", newUrl)
      .executeTakeFirst();
    if (existing || (old.name && old.name !== id)) {
      console.error(`Cannot migrate ${id}: conflicting plugin record`);
      continue;
    }

    let staging: string | undefined;
    let installedDir: string | undefined;
    try {
      const response = await fetch(newUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const manifest = await response.json();
      if (
        manifest.id !== id ||
        typeof manifest.version !== "string" ||
        !manifest.version ||
        (manifest.min_version &&
          (typeof manifest.min_version !== "string" ||
            compareSemanticVersions(manifest.min_version, currentVersion) ===
              -1)) ||
        (old.version &&
          compareSemanticVersions(old.version, manifest.version) === -1) ||
        !Array.isArray(manifest.files) ||
        !manifest.files.length
      ) {
        throw new Error("Invalid, incompatible or older plugin manifest");
      }

      const names = new Set<string>();
      await fs.mkdir(dataDir, { recursive: true });
      staging = await fs.mkdtemp(path.join(dataDir, "migration-"));
      for (const file of manifest.files) {
        if (typeof file !== "string" || !file.startsWith(`${newBase}${id}/`)) {
          throw new Error("Invalid plugin file URL");
        }
        const name = file.slice(file.lastIndexOf("/") + 1);
        if (
          !/^[\w.-]+$/.test(name) ||
          name === "." ||
          name === ".." ||
          names.has(name)
        ) {
          throw new Error("Invalid or duplicate plugin filename");
        }
        names.add(name);
        const result = await fetch(file);
        if (!result.ok) throw new Error(`HTTP ${result.status} for ${file}`);
        await fs.writeFile(
          path.join(staging, name),
          Buffer.from(await result.arrayBuffer()),
        );
      }
      if (!names.has("index.ts") && !names.has("index.js")) {
        throw new Error("Plugin entrypoint missing");
      }

      const hash = createHash("sha256").update(newUrl).digest("hex");
      const destination = path.join(dataDir, hash);
      // Do not replace an existing installation or leftover directory.
      await fs.mkdir(destination);
      installedDir = destination;
      for (const name of Array.from(names)) {
        await fs.rename(path.join(staging, name), path.join(destination, name));
      }
      const result = await db
        .updateTable("plugins")
        .set({
          url: newUrl,
          name: id,
          version: manifest.version,
          installed: 1,
        })
        .where("url", "=", oldUrl)
        .executeTakeFirst();
      if (result.numUpdatedRows !== BigInt(1))
        throw new Error("Plugin record changed during migration");
      installedDir = undefined;
      skipped.delete(newUrl);
    } catch (error) {
      console.error(
        `Could not migrate ${id}; keeping the existing plugin:`,
        error,
      );
    } finally {
      if (staging) await fs.rm(staging, { recursive: true, force: true });
      if (installedDir)
        await fs.rm(installedDir, { recursive: true, force: true });
    }
  }
  return urls.filter((url) => !skipped.has(url));
}
