import type { PickerOptions, Provider, StoredWatchlist } from "./types.ts";
import type { ParsedList } from "./types.ts";
import type { TitleEnrichment } from "./titles.ts";
import { eligibleTitles, mergeEnrichment } from "./titles.ts";
import { PROVIDER_NAMES } from "./provider.ts";

/** A result carries only identity; its details always come from the current source list. */
export type PickerSelection = { kind: "idle" } | { kind: "result"; id: string };

export type PickerState = {
  options: PickerOptions;
  /** Each provider keeps its pick for the session, so switching away and back restores it. */
  selections: Record<Provider, PickerSelection>;
  error: string | null;
  warning: { kind: "restore" | "unsaved"; message: string } | null;
  lastAction: "restored" | "imported" | "changed";
  revision: number;
};

export type PickerAction =
  | { type: "provider"; provider: Provider }
  | { type: "import"; parsed: ParsedList; fileName: string; now: number }
  | { type: "filter"; checked: boolean; now: number }
  | { type: "pick"; id: string }
  | { type: "clear" }
  | { type: "enrich"; id: string; details: TitleEnrichment; now: number }
  | { type: "error"; message: string };

export function createPickerState(options: PickerOptions, warning: string | null = null): PickerState {
  return { options, selections: { imdb: { kind: "idle" }, letterboxd: { kind: "idle" } }, error: null, warning: warning ? { kind: "restore", message: warning } : null, lastAction: "restored", revision: 0 };
}

/** Read the current source; an absent source still allows a provider-specific filter preference. */
export function currentList(state: PickerState): StoredWatchlist | null {
  return state.options.lists[state.options.selectedProvider];
}

/** Read the selected provider's pick. */
export function currentSelection(state: PickerState): PickerSelection {
  return state.selections[state.options.selectedProvider];
}

function replaceSelection(state: PickerState, selection: PickerSelection): PickerState {
  return { ...state, selections: { ...state.selections, [state.options.selectedProvider]: selection } };
}

function replaceList(state: PickerState, list: StoredWatchlist | null): PickerState {
  const provider = state.options.selectedProvider;
  return { ...state, options: { ...state.options, lists: { ...state.options.lists, [provider]: list } } };
}

function emptyList(provider: Provider, now: number): StoredWatchlist {
  return { provider, items: [], moviesOnly: false, fileName: "", importedAt: now };
}

/** Pure transitions keep related list, selection, and feedback changes together. */
export function pickerReducer(state: PickerState, action: PickerAction): PickerState {
  const provider = state.options.selectedProvider;
  const list = currentList(state);
  switch (action.type) {
    case "provider":
      return { ...state, options: { ...state.options, selectedProvider: action.provider }, error: null, lastAction: "restored" };
    case "import": {
      if (action.parsed.provider !== provider) return { ...state, error: `This CSV is from ${PROVIDER_NAMES[action.parsed.provider]}. Select ${PROVIDER_NAMES[action.parsed.provider]} before importing it.` };
      const next = replaceList(state, { ...action.parsed, moviesOnly: list?.moviesOnly ?? false, fileName: action.fileName, importedAt: action.now });
      return { ...replaceSelection(next, { kind: "idle" }), error: null, lastAction: "imported", revision: state.revision + 1 };
    }
    case "filter": {
      const source = list ?? emptyList(provider, action.now);
      const next = replaceList(state, { ...source, moviesOnly: action.checked, updatedAt: action.now });
      const visible = eligibleTitles(source.items, action.checked);
      const selection = currentSelection(state);
      const selectedId = selection.kind === "result" ? selection.id : null;
      const selectedVisible = visible.some(item => item.id === selectedId);
      return { ...replaceSelection(next, selectedVisible ? selection : { kind: "idle" }), error: null, lastAction: "changed" };
    }
    case "pick":
      return list && eligibleTitles(list.items, list.moviesOnly).some(item => item.id === action.id)
        ? { ...replaceSelection(state, { kind: "result", id: action.id }), error: null, lastAction: "changed" } : state;
    case "clear":
      return { ...replaceSelection(replaceList(state, null), { kind: "idle" }), error: null, lastAction: "restored", revision: state.revision + 1 };
    case "enrich":
      return list && list.items.some(item => item.id === action.id)
        ? replaceList(state, { ...list, items: list.items.map(item => item.id === action.id ? mergeEnrichment(item, action.details) : item), updatedAt: action.now }) : state;
    case "error":
      return { ...state, error: action.message };
  }
}

/** Derive status from the actual source/filter instead of maintaining a second title count. */
export function pickerStatus(state: PickerState): string {
  const list = currentList(state);
  if (!list?.items.length) return `Upload your ${PROVIDER_NAMES[state.options.selectedProvider]} CSV to get started`;
  const count = eligibleTitles(list.items, list.moviesOnly).length;
  if (!count) return "Filter hides every title — uncheck to pick again";
  const titles = `${count} ${count === 1 ? "title" : "titles"}`;
  if (state.lastAction === "imported") return `Imported ${titles}`;
  return state.lastAction === "restored" ? `${titles} saved` : `${titles} in list`;
}
