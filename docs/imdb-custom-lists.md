# IMDb watchlist and custom-list verification

Issue [#2](https://github.com/Synneks/imdb-watchlist-random-movie-picker/issues/2)
uses the existing IMDb CSV parser and extension importer; no second importer was
introduced. The browser provider model and shared picker/static copy are owned
by issues #1/#4 and retain the `parseImdbWatchlistCsv(text): Title[]` interface.

## Implemented extension guarantees

- Supported inputs: canonical IMDb watchlist/user paths, custom-list paths, and
  bare user/list IDs. Query/fragment parameters are discarded. Other hosts,
  credentials, non-HTTP schemes, unrelated paths and trailing edit/ratings paths
  are rejected. `ls` and `ur` IDs are normalized to lowercase; `p.` profile IDs
  keep their case.
- Page totals must be explicit nonnegative integers from recognized structured
  data. An import is complete when the unique IMDb IDs match the total, or when
  the rows read match it and the last page added a title. The second case covers
  lists that contain a title twice. A page with no new titles always fails,
  because it cannot be told apart from a repeated page. Unreadable rows do not count.
- Pages use list order for custom lists and detail view for watchlists. The
  full source is collected before local movie filtering, avoiding ambiguity
  between a filtered response and an unfiltered reported total.
- Missing/failed/repeated pages, unknown/changing totals, and the 100-page cap
  are recoverable errors. DOM-only extraction is rejected because it cannot
  establish the intended total. No incomplete result replaces a cache.
- A recognized empty list is a successful read. Unknown title types remain in
  the movie pool, matching existing browser semantics.
- Cache version 3 includes `moviesOnly`, `complete: true`, and `sourceCount` in
  addition to `source`, `items`, and `fetchedAt`. Cache reuse requires source,
  filter, version and freshness to match; sparse metadata is accepted. The
  hour TTL remains. Old caches require reimport; sync settings are unchanged.
- Settings are checked again before saving an acquisition. A changed source or
  filter discards that result. Refresh bypasses cache and reports failures while
  retaining a prior compatible result. Status only counts compatible caches.
- Imports do not survive a worker stop. On startup the worker turns a leftover
  `running` state into a retryable "Import interrupted" error, so closing the
  browser during an import cannot lock the popup.

## Automated evidence

Run from the repository root after installing browser dependencies:

```sh
(cd browser-app && npm ci)
node --test tests/imdb-custom-lists.test.mjs
(cd browser-app && npm run build && npm run lint)
node --check chrome-extension/lib/watchlist.js
node --check chrome-extension/lib/injected-scrape.js
node --check chrome-extension/background/service-worker.js
node --check chrome-extension/popup/popup.js
```

The focused Node tests cover custom-list columns, metadata, duplicate identities,
BOM/CRLF, quoted commas/newlines, fallback title URLs, movie filtering, random
pool membership, storage restore/replace/clear, failed parsing without storage
replacement, URL normalization/rejection, multi-page custom lists and watchlists,
overlapping/repeated/failed pages, access/unknown-total failures, empty lists,
the page cap, cache source/filter/TTL/version, sparse titles, forced refresh,
failed-refresh recovery, settings changes during acquisition, lists with duplicate
entries and recovery from an interrupted import.

The tests use a synthetic CSV, structured page fixtures and a full-column CSV of
unconfirmed provenance, documented in `tests/fixtures/imdb/README.md`. They exercise existing supported shapes,
not a captured current IMDb response. The storage checks are module-level;
they do not establish rendered React interaction behavior.

## Remaining manual acceptance checks

An isolated headless Chromium session against local Vite passed browser UI
import of four unique fixture titles, reload/restore, filtering to three, picking
and checking the canonical IMDb result href, failed-import preservation,
replacement, filtering to zero and recovery, and clear. IMDb enrichment and
Google Fonts requests were blocked. This was a one-off CDP check using the
synthetic fixture; it did not open the destination in a logged-in IMDb session.

On 2026-12-07 the same browser flow passed headless with
`marvel-studios-movies.csv` (42 unique titles), with external requests blocked.
The unpacked extension was also loaded in Chromium 155 against a local server
standing in for IMDb. Multi-page list and watchlist imports by URL and bare ID,
403/404/human-check pages, failed and repeated later pages, source/filter changes,
refresh, cache expiry, retry and the import panel behaved as described above.
Live IMDb was not reached: it returned 403 or a human check to the test browser.

No authenticated Chrome/IMDb session or export with confirmed provenance has been
used. These acceptance items remain unverified:

1. Confirm and record where `marvel-studios-movies.csv` came from, or capture another
   sanitized export, and compare its unique count and IMDb links with the source.
2. Open a picked title from the browser app on live IMDb. Restoring old saved lists
   is no longer required; legacy formats are unsupported.
3. Load the unpacked extension in Chrome. Import a real custom list spanning
   multiple pages and compare its unique count to IMDb. Repeat with a watchlist and
   with a list that contains a title twice.
4. On live IMDb, from the toolbar popup, exercise public, accessible private, inaccessible private and deleted lists;
   failed later-page requests; import-panel persistence; source/filter changes;
   refresh; cache expiry; retry; and opening picked titles.
5. Confirm IMDb still honors the `page` query parameter and recognized
   `__NEXT_DATA__` shapes. If it repeats a page or uses a new format, the importer
   now fails clearly instead of silently claiming a complete pool.
