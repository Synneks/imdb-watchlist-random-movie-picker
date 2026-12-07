# Browser library, multi-list picking, and shared extension access

Status: proposed implementation plan, recorded on 2026-11-13. None of the library features below are implemented yet. The [codebase guide](codebase-guide.md) describes the current applications; this document describes the intended changes. Follow the [coding principles](coding-principles.md) during implementation.

## Architecture and behavior

Keep GitHub Pages as the only deployment. Store the library in **IndexedDB owned by the website**, with no accounts, backend, or automatic cross-device synchronization. IndexedDB supports structured data and transactions; the 10,000-film limit is an application rule, while browser quota failures still need handling. See the [storage documentation](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).

The extension will access this library through a content script and an open app tab. It can open the tab when needed. Both interfaces will use the website's library operations rather than maintain separate databases. Chrome supports communication between extension contexts and content scripts on a website. See the [Chrome documentation](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts).

```mermaid
flowchart LR
    CSV[IMDb / Letterboxd CSV] --> Web[Web app]
    URL[List URL] --> Ext[Chrome extension]
    Ext <-->|Messages through app tab| Web
    Web <--> Library[(IndexedDB library)]
    Web <-->|Export / restore| Backup[Backup JSON file]
```

Agreed behavior:

- Import multiple named lists from either provider; select any combination through a checkbox dropdown with **All lists**.
- Pick uniformly from distinct eligible identities, so appearing in several selected lists does not increase a film's chance.
- Allow repeat picks until the user removes a film.
- Retain the latest **10 pick events**, including repeated results, across reloads.
- Search the entire imported library, independently of the selected picking lists.
- Removal hides a film from normal library results and excludes it from all matching lists. It is reversible and survives reimport.
- Preserve imported memberships when removing films; these actions affect local picking only.
- Export and restore the complete library through a versioned JSON backup. Restore replaces the destination library after preview and confirmation.

**Identity limitation:** use canonical provider-native identities for deduplication and removal. The same film imported from IMDb and Letterboxd can remain two identities, as can unresolved Letterboxd short-link/slug aliases. Cross-provider matching is deferred; title and year must not silently merge films. See the [Letterboxd identity notes](letterboxd-support.md).

## Data and implementation structure

Use these persisted records:

| Record | Responsibility |
| --- | --- |
| **Title** | Canonical provider identity and normalized film metadata, stored once across lists |
| **List** | Stable local ID, editable name, provider, source provenance, timestamps, and ordered title references |
| **Removal** | Remembered exclusion keyed by title identity, with enough information to display and undo it |
| **Pick event** | Event ID, time, title identity, and a small title/source snapshot that survives list deletion |
| **Preferences** | All/custom list selection, movie filter, and provider theme/help preference |
| **Database metadata** | Schema version, committed revision, and operation receipts for safe message retries |

Keep the existing parsing, identity validation, and metadata enrichment modules. Introduce a library module with a small interface for importing/replacing lists, querying titles, picking, removing/restoring titles, and exporting/restoring backups. Put IndexedDB access behind this interface; keep pool construction and state calculations pure.

Important contracts:

- **Capacity:** at most 10,000 distinct provider-native identities referenced by imported lists, including removed films. Overlapping memberships count once; history and removal-only records do not consume library slots. Reject over-limit imports completely rather than truncate them.
- **Imports:** CSV imports add a named list by default. Replacement is an explicit action on an existing list. Repeated canonical source URLs offer replacement of their existing list.
- **Filtering:** one Movies & TV movies filter applies to the combined picking pool; unknown types remain eligible. The provider toggle controls import guidance and theme, independently of list selection.
- **Persistence:** commit related changes atomically. Preserve the previous durable data on failure, keep usable session state visibly marked unsaved, and allow retry or export.
- **Concurrency:** serialize commands within each app instance and check database revisions transactionally. Notify other tabs after commits; stale or unsaved sessions must not overwrite newer data silently.
- **Startup:** convert only the currently supported saved format into the new library, retaining the old snapshot until conversion succeeds. Do not add support for older historical formats.

## Incremental delivery tasks

### 1. Introduce the IndexedDB library foundation

Implement the records, runtime validation, transactions, revision handling, and asynchronous startup. Convert existing saved IMDb and Letterboxd lists while preserving their titles, names, and selected theme.

Keep the current picker usable during this increment. Seed the new global movie filter from the currently selected provider's preference.

**Done when:** existing saved data restores, the picker still works, failed writes preserve the previous database, and the 10,000-identity rule is enforced.

### 2. Add multi-list management and selection

Add list creation through CSV import, rename, explicit replacement, and deletion. Show provider and title counts. Replacement preserves the list's local ID; deletion retains history and remembered removals.

Add the accessible checkbox dropdown. **All lists** includes future imports automatically; custom selection remembers exact list IDs. New libraries default to All lists. An empty selection disables picking and explains why.

Build the pool as the union of selected lists, apply filtering, deduplicate by identity, then choose uniformly.

**Done when:** overlapping lists do not bias selection, both providers can participate, and list selection survives reloads.

### 3. Persist the latest 10 picks

Record each successful pick and its history event together. Display newest first, with native film links. Reopening a history result does not create another event.

Retain title/source snapshots so replacing or deleting a source does not erase recent history. Provide a clear-history action.

**Done when:** three picks remain available after reload, duplicates appear as separate events, and the eleventh event evicts only the oldest event.

### 4. Add library search and remembered removal

Add case-insensitive title search with year/provider information, list memberships, and native website links. Render results in pages of 50.

Offer **Remove from picks** from search, the current result, and history. Add a **Show removed** view with Restore. Removed titles remain excluded after source replacement or reimport; clearing history does not restore them.

**Done when:** a user can find a previously watched film without picking it first, remove it everywhere that identity appears, and undo the removal.

### 5. Add complete backup and restore

Export lists, normalized titles, memberships, removals, the retained history, and preferences. Include a format identifier, schema version, and export timestamp; exclude transient extension/cache data.

Validate the whole backup before presenting counts and replacement confirmation. Restore in one transaction. Reject unsupported versions, invalid references, and over-limit libraries without changing existing data.

**Done when:** export from one browser and restore into another reproduces the library and picking exclusions.

This app backup is separate from the [IMDb-to-Letterboxd transfer feature](imdb-to-letterboxd-transfer.md); it does not write to a provider account.

### 6. Preserve complete extension imports

Separate complete acquired lists from the extension's filtered picking pool. Bump the cache version so an older filtered cache cannot be handed off as a full source.

Normalize extension records into the browser's title contract, including provider identity and numeric runtime. Preserve completeness checks and reject partial acquisitions.

Use existing supported URLs: IMDb watchlists/custom lists and public Letterboxd custom lists. Additional URL types remain separate work.

**Dependency:** independent of tasks 2–5.

### 7. Connect extension imports to the library

Add **Add to library** after a successful URL import. Open or reuse the app tab, establish the bridge, and display the import preview before saving.

Use a versioned message contract with request IDs, explicit results/errors, and retry-safe mutations. Restrict the bridge to the production app origin and repository path; validate messages on both sides. Keep film data out of URLs.

**Done when:** either provider's complete imported list reaches the same library as CSV imports, and retries cannot create duplicate lists.

**Dependencies:** tasks 2 and 6.

### 8. Use the shared library from the extension picker

Add shared list selection, random picking, the latest 10 results, and removal/restore actions to the popup. Route these through the website's library operations and retire the independent cached-list picking path.

Keep search, list management, and backups in the web app, with an **Open library** action from the extension. If the app tab cannot load or disconnects, show a recoverable connection error rather than create another library.

**Dependencies:** tasks 3, 4, and 7.

## Validation and delivery defaults

Each increment includes relevant regression tests and documentation updates, including the separately authored static instructions and current storage contracts.

Required coverage:

- Existing IMDb/Letterboxd parsing, provider isolation, sparse metadata, and failed-import preservation.
- Exactly 10,000 identities accepted; 10,001 rejected atomically; overlap counted once.
- All/custom/empty selection, uniform pool construction, and zero eligible films.
- Ten-event retention, repeated picks, history snapshots, and removal/undo across reimports.
- Backup round-trip, malformed or unsupported backups, and failed restore preservation.
- Real-browser IndexedDB failures, reloads, concurrent tabs, and responsive search at capacity.
- Extension handoff, filter-independent acquisition, worker restart, duplicate delivery, disconnected tabs, and protocol mismatch.

Run the existing build, lint, and regression suites, plus real-browser checks for changed workflows. Verify live provider acquisition separately from fixtures.

**Defaults:** native IndexedDB behind the library module; existing GitHub Pages URL retained; no new cross-provider matching service, provider-account writes, automatic synchronization, or full offline-loading guarantee. Tasks are delivery units for separate changes; the first five produce a complete usable web library before extension integration.
