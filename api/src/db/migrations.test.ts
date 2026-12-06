import { readdirSync, readFileSync } from "node:fs";
import { type } from "arktype";
import { describe, expect, it } from "vitest";

const JournalEntry = type({ idx: "number.integer", when: "number.integer", tag: "string" });
const Journal = type({ entries: JournalEntry.array() });
const Snapshot = type({ id: "string", prevId: "string" });

type Migrations = {
  /** The journal entries, in file order. */
  entries: (typeof JournalEntry.infer)[];
  /** The `.sql` file names without the extension. */
  sqlTags: string[];
  /** The snapshots, ordered by file name; `name` is the number prefix, such as `0007`. */
  snapshots: (typeof Snapshot.infer & { name: string })[];
};

/**
 * Snapshot chain breaks that are history: snapshot name to its exact stale `prevId`. 0003 was
 * generated on a branch from an earlier 0002 that was regenerated later, so its `prevId` points at
 * a snapshot that no longer exists. The snapshots only feed `drizzle-kit generate`; no applied SQL
 * depends on this link.
 */
const historicalChainBreaks: ReadonlyMap<string, string> = new Map([
  ["0003", "f7cf8a22-f8d6-41e0-8c48-f1d6f85dad81"],
]);

/**
 * Returns the problems that would make drizzle skip or lose a migration; empty means sound.
 * Drizzle applies a migration only if its journal `when` is newer than the last applied one, so a
 * renamed (not regenerated) migration with an older `when` passes on a fresh database and is
 * skipped in production. A `.sql` file without a journal entry is never applied either.
 */
function migrationProblems(
  { entries, sqlTags, snapshots }: Migrations,
  acceptedChainBreaks: ReadonlyMap<string, string> = new Map(),
): string[] {
  const problems: string[] = [];
  entries.forEach((entry, position) => {
    if (entry.idx !== position) {
      problems.push(`${entry.tag}: idx ${entry.idx} at position ${position}`);
    }
    if (entries.findIndex((other) => other.tag === entry.tag) !== position) {
      problems.push(`${entry.tag}: more than one journal entry`);
    }
    const previous = entries[position - 1];
    if (previous && entry.when <= previous.when) {
      problems.push(
        `${entry.tag}: when ${entry.when} is not after ${previous.tag} (${previous.when})`,
      );
    }
  });
  const journalTags = new Set(entries.map((entry) => entry.tag));
  for (const tag of sqlTags) {
    if (!journalTags.has(tag)) problems.push(`${tag}.sql has no journal entry`);
  }
  const sqlTagSet = new Set(sqlTags);
  for (const tag of journalTags) {
    if (!sqlTagSet.has(tag)) problems.push(`${tag} has no .sql file`);
  }
  snapshots.forEach((snapshot, position) => {
    const previous = snapshots[position - 1];
    const accepted = acceptedChainBreaks.get(snapshot.name) === snapshot.prevId;
    if (previous && snapshot.prevId !== previous.id && !accepted) {
      problems.push(`${snapshot.name}_snapshot: prevId is not the id of ${previous.name}_snapshot`);
    }
  });
  return problems;
}

/** Reads the real migrations of the API. */
function readMigrations(): Migrations {
  const folder = new URL("../../drizzle/", import.meta.url);
  const meta = new URL("meta/", folder);
  const readJson = (url: URL): unknown => JSON.parse(readFileSync(url, "utf8"));
  return {
    entries: Journal.assert(readJson(new URL("_journal.json", meta))).entries,
    sqlTags: readdirSync(folder)
      .filter((file) => file.endsWith(".sql"))
      .map((file) => file.slice(0, -".sql".length)),
    snapshots: readdirSync(meta)
      .filter((file) => file.endsWith("_snapshot.json"))
      .sort()
      .map((file) => ({
        ...Snapshot.assert(readJson(new URL(file, meta))),
        name: file.slice(0, -"_snapshot.json".length),
      })),
  };
}

const good: Migrations = {
  entries: [
    { idx: 0, when: 100, tag: "0000_first" },
    { idx: 1, when: 200, tag: "0001_second" },
    { idx: 2, when: 300, tag: "0002_third" },
  ],
  sqlTags: ["0000_first", "0001_second", "0002_third"],
  snapshots: [
    { name: "0000", id: "a", prevId: "00000000-0000-0000-0000-000000000000" },
    { name: "0001", id: "b", prevId: "a" },
    { name: "0002", id: "c", prevId: "b" },
  ],
};

describe("the migrations", () => {
  it("are sound, so that production applies every one of them", () => {
    expect(migrationProblems(readMigrations(), historicalChainBreaks)).toEqual([]);
  });

  it("accept a sound set", () => {
    expect(migrationProblems(good)).toEqual([]);
  });

  it("refuse a journal out of idx order or with a gap", () => {
    const [first, second, third] = good.entries;
    if (!first || !second || !third) throw new Error("The fixture has three entries.");
    expect(migrationProblems({ ...good, entries: [first, { ...second, idx: 2 }, third] })).toEqual([
      "0001_second: idx 2 at position 1",
    ]);
  });

  it("refuse a when that is not after the previous one, as a renamed migration has", () => {
    const [first, second, third] = good.entries;
    if (!first || !second || !third) throw new Error("The fixture has three entries.");
    expect(
      migrationProblems({ ...good, entries: [first, second, { ...third, when: 150 }] }),
    ).toEqual(["0002_third: when 150 is not after 0001_second (200)"]);
    expect(
      migrationProblems({ ...good, entries: [first, second, { ...third, when: 200 }] }),
    ).toEqual(["0002_third: when 200 is not after 0001_second (200)"]);
  });

  it("refuse a .sql file without a journal entry, and an entry without a .sql file", () => {
    expect(migrationProblems({ ...good, sqlTags: [...good.sqlTags, "0003_orphan"] })).toEqual([
      "0003_orphan.sql has no journal entry",
    ]);
    expect(migrationProblems({ ...good, sqlTags: good.sqlTags.slice(0, 2) })).toEqual([
      "0002_third has no .sql file",
    ]);
  });

  it("refuse a tag with two journal entries, which drizzle would run twice", () => {
    const repeated = { idx: 3, when: 400, tag: "0001_second" };
    expect(migrationProblems({ ...good, entries: [...good.entries, repeated] })).toEqual([
      "0001_second: more than one journal entry",
    ]);
  });

  it("refuse a snapshot whose prevId is not the id of the previous snapshot", () => {
    const [first, second, third] = good.snapshots;
    if (!first || !second || !third) throw new Error("The fixture has three snapshots.");
    const broken = { ...good, snapshots: [first, second, { ...third, prevId: "a" }] };
    expect(migrationProblems(broken)).toEqual([
      "0002_snapshot: prevId is not the id of 0001_snapshot",
    ]);
    expect(migrationProblems(broken, new Map([["0002", "a"]]))).toEqual([]);
    expect(migrationProblems(broken, new Map([["0002", "x"]]))).toEqual([
      "0002_snapshot: prevId is not the id of 0001_snapshot",
    ]);
  });
});
