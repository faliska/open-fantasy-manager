import fs from "fs/promises";
import os from "os";
import path from "path";
import { createHash } from "crypto";
import SQLite from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { DB } from "../types/db";
import { loadDefaultStore, migrateDefaultPlugins } from "./defaultStore";
import bundledStore from "../store/default_store.json";

const oldUrl =
  "https://raw.githubusercontent.com/Lukasdotcom/fantasy-manager/main/store/EPL/EPL.json";
const newUrl = bundledStore[1];
const fileUrl = newUrl.replace("EPL.json", "index.ts");
let db: Kysely<DB>;
let dir: string;

beforeEach(async () => {
  db = new Kysely<DB>({
    dialect: new SqliteDialect({ database: new SQLite(":memory:") }),
  });
  await db.schema
    .createTable("plugins")
    .addColumn("url", "varchar", (col) => col.primaryKey())
    .addColumn("name", "varchar")
    .addColumn("settings", "varchar", (col) => col.notNull())
    .addColumn("version", "varchar", (col) => col.notNull())
    .addColumn("enabled", "integer", (col) => col.notNull())
    .addColumn("installed", "integer", (col) => col.notNull())
    .execute();
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "fantasy-store-test-"));
});

afterEach(async () => {
  jest.restoreAllMocks();
  await db.destroy();
  await fs.rm(dir, { recursive: true, force: true });
});

async function addOldPlugin() {
  await db
    .insertInto("plugins")
    .values({
      url: oldUrl,
      name: "EPL",
      settings: '{"token":"kept"}',
      version: "1.1.0",
      enabled: 1,
      installed: 1,
    })
    .execute();
}

function mockDownload(failFile = false) {
  jest.spyOn(global, "fetch").mockImplementation(async (input) => {
    if (input === newUrl) {
      return Response.json({ id: "EPL", version: "1.1.0", files: [fileUrl] });
    }
    return failFile
      ? new Response("", { status: 503 })
      : new Response("export default {};");
  });
}

test("migrates only after downloading while preserving settings and enabled state", async () => {
  await addOldPlugin();
  mockDownload();
  expect(await migrateDefaultPlugins(db, [newUrl], "1.23.0", dir)).toEqual([
    newUrl,
  ]);
  expect(await db.selectFrom("plugins").selectAll().execute()).toEqual([
    expect.objectContaining({
      url: newUrl,
      name: "EPL",
      enabled: 1,
      installed: 1,
      settings: '{"token":"kept"}',
    }),
  ]);
  const hash = createHash("sha256").update(newUrl).digest("hex");
  expect(await fs.readFile(path.join(dir, hash, "index.ts"), "utf8")).toBe(
    "export default {};",
  );
});

test("keeps the existing plugin and avoids a duplicate if a download fails", async () => {
  await addOldPlugin();
  mockDownload(true);
  expect(await migrateDefaultPlugins(db, [newUrl], "1.23.0", dir)).toEqual([]);
  expect(await db.selectFrom("plugins").selectAll().execute()).toEqual([
    expect.objectContaining({
      url: oldUrl,
      enabled: 1,
      installed: 1,
      settings: '{"token":"kept"}',
    }),
  ]);
  expect(await fs.readdir(dir)).toEqual([]);
});

test("does not overwrite an existing destination plugin", async () => {
  await addOldPlugin();
  await db
    .insertInto("plugins")
    .values({
      url: newUrl,
      name: "EPL",
      settings: "{}",
      version: "1.1.0",
      enabled: 0,
      installed: 0,
    })
    .execute();
  const fetchSpy = jest.spyOn(global, "fetch");
  expect(await migrateDefaultPlugins(db, [newUrl], "1.23.0", dir)).toEqual([]);
  expect(await db.selectFrom("plugins").selectAll().execute()).toHaveLength(2);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("falls back to the bundled catalog when the remote store fails", async () => {
  jest
    .spyOn(global, "fetch")
    .mockResolvedValue(new Response("", { status: 503 }));
  expect(await loadDefaultStore()).toEqual(bundledStore);
});

test("refuses a downgrade or an incompatible replacement", async () => {
  await addOldPlugin();
  const fetchSpy = jest.spyOn(global, "fetch");
  fetchSpy.mockResolvedValueOnce(
    Response.json({ id: "EPL", version: "1.0.0", files: [fileUrl] }),
  );
  expect(await migrateDefaultPlugins(db, [newUrl], "1.23.0", dir)).toEqual([]);
  fetchSpy.mockResolvedValueOnce(
    Response.json({
      id: "EPL",
      version: "1.2.0",
      min_version: "2.0.0",
      files: [fileUrl],
    }),
  );
  expect(await migrateDefaultPlugins(db, [newUrl], "1.23.0", dir)).toEqual([]);
  expect(await db.selectFrom("plugins").selectAll().execute()).toEqual([
    expect.objectContaining({ url: oldUrl, enabled: 1 }),
  ]);
});
