import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createOptionsStorage } from "../src/storage.ts";
import { emptyOptions } from "../src/validation.ts";
import { parseWatchlistCsv } from "../src/csv.ts";
import type { Provider, StoredWatchlist } from "../src/types.ts";

const KEY = "watchlist-picker-options";
const values = new Map<string, string>();
let failWrites = false;
const repository = createOptionsStorage(() => ({
  getItem: key => values.get(key) ?? null,
  setItem(key, value) { if (failWrites) throw new Error("quota"); values.set(key, value); },
}));
beforeEach(() => { values.clear(); failWrites = false; });

function list(provider: Provider): StoredWatchlist {
  const text = provider === "imdb" ? "Const,Title\ntt123,Original" : "Name,Letterboxd URI\nOriginal,https://letterboxd.com/film/original/";
  return { ...parseWatchlistCsv(text), fileName: `${provider}.csv`, sourceName: "Original list", importedAt: 123, moviesOnly: true, importWarnings: ["Source diagnostic"] };
}

test("one unversioned key stores two provider slots with exactly one selected flag", () => {
  const options = { selectedProvider: "letterboxd" as const, lists: { imdb: list("imdb"), letterboxd: list("letterboxd") } };
  assert.deepEqual(repository.save(options), { ok: true });
  assert.deepEqual([...values.keys()], [KEY]);
  assert.deepEqual(JSON.parse(values.get(KEY)!), {
    imdb: { selected: false, watchlist: options.lists.imdb },
    letterboxd: { selected: true, watchlist: options.lists.letterboxd },
  });
  assert.deepEqual(repository.load().options, options);
});

test("loading options reads only the current key without writing", () => {
  const options = { selectedProvider: "letterboxd" as const, lists: { imdb: list("imdb"), letterboxd: list("letterboxd") } };
  values.set(KEY, JSON.stringify({
    imdb: { selected: false, watchlist: options.lists.imdb },
    letterboxd: { selected: true, watchlist: options.lists.letterboxd },
  }));
  const before = new Map(values);
  const reads: string[] = [];
  const readOnly = createOptionsStorage(() => ({
    getItem(key) { reads.push(key); return values.get(key) ?? null; },
    setItem() { assert.fail("Loading must not write"); },
  }));
  assert.deepEqual(readOnly.load(), { options, warning: null });
  assert.deepEqual(reads, [KEY]);
  assert.deepEqual(values, before);
});

test("failed saves report an error and preserve the saved snapshot", () => {
  const options = { selectedProvider: "imdb" as const, lists: { imdb: list("imdb"), letterboxd: null } };
  repository.save(options);
  const before = new Map(values);
  failWrites = true;
  assert.equal(repository.save(emptyOptions()).ok, false);
  assert.deepEqual(values, before);
  assert.deepEqual(repository.load().options, options);
});

test("clearing one provider preserves the other provider and selection", () => {
  repository.save({ selectedProvider: "letterboxd", lists: { imdb: null, letterboxd: list("letterboxd") } });
  assert.equal(repository.load().options.lists.imdb, null);
  assert.equal(repository.load().options.lists.letterboxd?.sourceName, "Original list");
  assert.equal(repository.load().options.selectedProvider, "letterboxd");
});

test("saved lists and titles require explicit providers", () => {
  const imdb = list("imdb");
  const { provider: _listProvider, ...missingListProvider } = imdb;
  const { provider: _titleProvider, ...missingTitleProvider } = imdb.items[0];
  for (const watchlist of [missingListProvider, { ...imdb, items: [missingTitleProvider] }]) {
    values.set(KEY, JSON.stringify({ imdb: { selected: true, watchlist }, letterboxd: { selected: false, watchlist: null } }));
    const { options, warning } = repository.load();
    assert.equal(options.lists.imdb, null);
    assert.match(warning!, /could not be restored/);
  }
});

test("saved runtime uses positive numeric minutes", () => {
  const imdb = list("imdb");
  for (const [runtimeMinutes, expected] of [[142, 142], [0, null], [-1, null], ["142", null], [null, null]] as const) {
    values.set(KEY, JSON.stringify({ imdb: { selected: true, watchlist: { ...imdb, items: [{ ...imdb.items[0], runtimeMinutes }] } } }));
    assert.equal(repository.load().options.lists.imdb?.items[0].runtimeMinutes, expected);
  }
});

test("untrusted metadata is normalized and provider corruption stays isolated", () => {
  const imdb = list("imdb");
  values.set(KEY, JSON.stringify({
    imdb: { selected: true, watchlist: { ...imdb, items: [{ ...imdb.items[0], rating: "8.2", stars: ["Valid", 42], poster: "javascript:alert(1)" }] } },
    letterboxd: { selected: true, watchlist: imdb },
  }));
  const { options, warning } = repository.load();
  assert.equal(options.lists.imdb?.items[0].rating, null);
  assert.equal(options.lists.imdb?.items[0].poster, null);
  assert.deepEqual(options.lists.imdb?.items[0].stars, ["Valid"]);
  assert.equal(options.lists.letterboxd, null);
  assert.equal(options.selectedProvider, "letterboxd");
  assert.match(warning!, /could not be restored/);
});

test("missing, corrupt and inaccessible storage produce distinct feedback", () => {
  assert.equal(repository.load().warning, null);
  values.set(KEY, "{");
  assert.match(repository.load().warning!, /could not be restored/);
  const blocked = createOptionsStorage(() => { throw new Error("denied"); });
  assert.match(blocked.load().warning!, /unavailable/);
  assert.equal(blocked.save(emptyOptions()).ok, false);
});
