import {
  writeText as writeClipboard,
  readText as readClipboard,
} from "@tauri-apps/plugin-clipboard-manager";

import { getServerUrl } from "./server";
import type {
  ApplyResult,
  Card,
  CardSelection,
  Category,
  Deck,
  DeckField,
  FieldValues,
  Grade,
  GradeResult,
  ImportResult,
  SrCard,
  SrDeckStats,
  StoryPrompt,
  StoryRequest,
} from "./types";

/** Every server error arrives as a plain message. */
export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Calls a command on the server: `POST /api/<command>` with the arguments as
 * JSON. Failures reject with a readable message.
 */
async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const base = getServerUrl();
  if (!base) throw new Error("no server is set up");
  let res: Response;
  try {
    res = await fetch(`${base}/api/${command}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  } catch {
    throw new Error(
      `Can't reach the server at ${base}. Is it running, and is this device on Tailscale?`,
    );
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    if (res.ok) throw new Error("the server sent a reply that is not JSON");
  }
  if (!res.ok) {
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `the server answered ${res.status} ${res.statusText}`;
    throw new Error(message);
  }
  return body as T;
}

export interface ImportDatabaseResult {
  /** Where the server kept its previous data, if it had any. */
  backup: string | null;
}

export const api = {
  listCategories: () => invoke<Category[]>("list_categories"),
  createCategory: (name: string) => invoke<Category>("create_category", { name }),
  updateCategory: (id: number, name: string) =>
    invoke<Category>("update_category", { id, name }),
  deleteCategory: (id: number) => invoke<void>("delete_category", { id }),

  listDecks: () => invoke<Deck[]>("list_decks"),
  getDeck: (id: number) => invoke<Deck>("get_deck", { id }),
  createDeck: (
    name: string,
    categoryId: number | null,
    description: string,
    fields: string[],
  ) => invoke<Deck>("create_deck", { name, categoryId, description, fields }),
  /** `fields` (normal decks only) is the new list; entries without an id are added. */
  updateDeck: (
    id: number,
    name: string,
    categoryId: number | null,
    description: string,
    fields?: { id: number | null; name: string }[],
  ) => invoke<Deck>("update_deck", { id, name, categoryId, description, fields }),
  deleteDeck: (id: number) => invoke<void>("delete_deck", { id }),
  setShownFirst: (deckId: number, fieldIds: number[]) =>
    invoke<DeckField[]>("set_shown_first", { deckId, fieldIds }),

  listCards: (deckId: number) => invoke<Card[]>("list_cards", { deckId }),
  listSelection: (selection: CardSelection) =>
    invoke<Card[]>("list_selection", { selection }),
  createCard: (deckId: number, values: FieldValues, comment: string, story: string) =>
    invoke<Card>("create_card", { deckId, values, comment, story }),
  updateCard: (id: number, values: FieldValues, comment: string, story: string) =>
    invoke<Card>("update_card", { id, values, comment, story }),
  deleteCard: (id: number) => invoke<void>("delete_card", { id }),
  moveCard: (id: number, toIndex: number) =>
    invoke<Card[]>("move_card", { id, toIndex }),
  importCards: (deckId: number, json: string, replace: boolean) =>
    invoke<ImportResult>("import_cards", { deckId, json, replace }),
  exportCards: (deckId: number) => invoke<string>("export_cards", { deckId }),

  createSrDeck: (
    name: string,
    categoryId: number | null,
    description: string,
    selections: CardSelection[],
  ) =>
    invoke<Deck>("create_sr_deck", {
      name,
      categoryId,
      description,
      selections,
    }),
  addToSrDeck: (srDeckId: number, selections: CardSelection[]) =>
    invoke<number>("add_to_sr_deck", { srDeckId, selections }),
  listSrCards: (srDeckId: number) => invoke<SrCard[]>("list_sr_cards", { srDeckId }),
  removeSrCards: (srCardIds: number[]) =>
    invoke<number>("remove_sr_cards", { srCardIds }),
  srQueue: (srDeckId: number, limit?: number, reviewAheadDays?: number) =>
    invoke<SrCard[]>("sr_queue", {
      srDeckId,
      limit: limit ?? null,
      reviewAheadDays: reviewAheadDays ?? null,
    }),
  srDeckStats: (srDeckId: number) => invoke<SrDeckStats>("sr_deck_stats", { srDeckId }),
  increaseSrLimits: (srDeckId: number, extraNew: number, extraReview: number) =>
    invoke<SrDeckStats>("increase_sr_limits", { srDeckId, extraNew, extraReview }),
  updateSrDeckSettings: (srDeckId: number, newPerDay: number, reviewPerDay: number) =>
    invoke<Deck>("update_sr_deck_settings", { srDeckId, newPerDay, reviewPerDay }),
  gradeSrCard: (srCardId: number, grade: Grade) =>
    invoke<GradeResult>("grade_sr_card", { srCardId, grade }),
  resetSrCard: (srCardId: number) => invoke<void>("reset_sr_card", { srCardId }),

  listStoryPrompts: () => invoke<StoryPrompt[]>("list_story_prompts"),
  createStoryPrompt: (name: string, prompt: string) =>
    invoke<StoryPrompt>("create_story_prompt", { name, prompt }),
  updateStoryPrompt: (id: number, name: string, prompt: string) =>
    invoke<StoryPrompt>("update_story_prompt", { id, name, prompt }),
  deleteStoryPrompt: (id: number) => invoke<void>("delete_story_prompt", { id }),
  buildStoryRequest: (promptId: number, selection: CardSelection) =>
    invoke<StoryRequest>("build_story_request", { promptId, selection }),
  applyStoryResponse: (deckId: number, response: string) =>
    invoke<ApplyResult>("apply_story_response", { deckId, response }),

  /** Replaces the server's data with the database of the old local-only app. */
  importDatabase: (database: string, wal: string | null, force: boolean) =>
    invoke<ImportDatabaseResult>("import_database", { database, wal, force }),
};

/**
 * Clipboard access goes through the Tauri plugin, which works on mobile too,
 * and falls back to the web API when it is unavailable (e.g. `vite dev`).
 */
export async function copyToClipboard(text: string): Promise<void> {
  try {
    await writeClipboard(text);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

export async function pasteFromClipboard(): Promise<string> {
  try {
    return await readClipboard();
  } catch {
    return await navigator.clipboard.readText();
  }
}
