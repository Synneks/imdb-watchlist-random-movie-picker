import type { PickerOptions } from "./types.ts";
import { decodeOptions, emptyOptions } from "./validation.ts";

const OPTIONS_KEY = "watchlist-picker-options";

function parseJson(raw: string): unknown {
  try { return JSON.parse(raw); }
  catch { return null; }
}

function serializeOptions(options: PickerOptions): string {
  return JSON.stringify({
    imdb: { selected: options.selectedProvider === "imdb", watchlist: options.lists.imdb },
    letterboxd: { selected: options.selectedProvider === "letterboxd", watchlist: options.lists.letterboxd },
  });
}

export type SaveResult = { ok: true } | { ok: false; error: string };
export type LoadedOptions = { options: PickerOptions; warning: string | null };
export type OptionsStorage = ReturnType<typeof createOptionsStorage>;
type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

/** Storage access is injected because browser permissions can reject even the property getter. */
export function createOptionsStorage(access: () => KeyValueStorage) {
  /** Loading saved options never writes to storage. */
  function load(): LoadedOptions {
    try {
      const storage = access();
      const raw = storage.getItem(OPTIONS_KEY);
      if (raw !== null) {
        const decoded = decodeOptions(parseJson(raw));
        return {
          options: decoded?.options ?? emptyOptions(),
          warning: !decoded || decoded.damaged ? "Some saved data could not be restored. Import the affected list again." : null,
        };
      }
      return { options: emptyOptions(), warning: null };
    } catch {
      return { options: emptyOptions(), warning: "Browser storage is unavailable. Changes cannot be saved." };
    }
  }

  /** Save the complete options snapshot and report storage failures. */
  function save(options: PickerOptions): SaveResult {
    try {
      const storage = access();
      storage.setItem(OPTIONS_KEY, serializeOptions(options));
      return { ok: true };
    } catch {
      return { ok: false, error: "Could not save changes. Browser storage may be blocked or full." };
    }
  }

  return { load, save };
}
