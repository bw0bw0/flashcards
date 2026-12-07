import { int, intArray, type Args } from "../args.ts";
import { invalid, type Db } from "../db.ts";

/** One of the pieces of information every card of a normal deck carries. */
export interface DeckField {
  id: number;
  name: string;
  /** 1-based order of the field within its deck. */
  position: number;
  /** Whether training asks with this field (the rest are revealed). */
  shownFirst: boolean;
}

/** A card's value for one of its deck's fields. */
export interface CardField {
  fieldId: number;
  name: string;
  value: string;
  shownFirst: boolean;
}

/** Fields new decks start with when none are given. */
export const DEFAULT_FIELDS = ["Front", "Back"];

/** Keys that imports and exports use for things other than fields. */
const RESERVED = new Set(["index", "comment", "story"]);

export function deckFields(db: Db, deckId: number): DeckField[] {
  return (
    db
      .prepare(
        `SELECT id, name, position, shown_first AS shownFirst
         FROM deck_field WHERE deck_id = ? ORDER BY position`,
      )
      .all(deckId) as unknown as (Omit<DeckField, "shownFirst"> & { shownFirst: number })[]
  ).map((field) => ({ ...field, shownFirst: field.shownFirst !== 0 }));
}

/** Trims field names and checks there is at least one and no clashes. */
function checkNames(names: string[]): string[] {
  const trimmed = names.map((name) => name.trim());
  if (trimmed.length === 0) throw invalid("a deck needs at least one field");
  const seen = new Set<string>();
  for (const name of trimmed) {
    if (!name) throw invalid("field names cannot be empty");
    const key = name.toLowerCase();
    if (RESERVED.has(key)) throw invalid(`\`${name}\` cannot be a field name`);
    if (seen.has(key)) throw invalid(`there are two fields called \`${name}\``);
    seen.add(key);
  }
  return trimmed;
}

/** Field names from a `fields` argument, or the defaults when it is absent. */
export function fieldNames(args: Args): string[] {
  const value = args.fields;
  if (value === undefined || value === null) return DEFAULT_FIELDS;
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
    throw invalid("missing or invalid argument `fields` (expected a list of names)");
  }
  return checkNames(value as string[]);
}

/** Gives a new deck its fields; the first one is shown first. */
export function insertFields(db: Db, deckId: number, names: string[]): void {
  const insert = db.prepare(
    "INSERT INTO deck_field (deck_id, name, position, shown_first) VALUES (?, ?, ?, ?)",
  );
  checkNames(names).forEach((name, i) => insert.run(deckId, name, i + 1, i === 0 ? 1 : 0));
}

/**
 * Makes a deck's fields match `fields`, in that order: entries with an id
 * rename an existing field, entries without one add a field, and fields left
 * out are deleted together with their values.
 */
export function syncFields(db: Db, deckId: number, value: unknown): void {
  if (!Array.isArray(value)) {
    throw invalid("missing or invalid argument `fields` (expected a list of fields)");
  }
  const wanted = value.map((item) => {
    if (typeof item !== "object" || item === null) throw invalid("invalid field");
    const v = item as Args;
    if (typeof v.name !== "string") throw invalid("every field needs a name");
    const id = v.id === undefined || v.id === null ? null : int(v, "id");
    return { id, name: v.name };
  });
  const names = checkNames(wanted.map((field) => field.name));

  const existing = new Set(deckFields(db, deckId).map((field) => field.id));
  const kept = new Set<number>();
  for (const field of wanted) {
    if (field.id === null) continue;
    if (!existing.has(field.id)) throw invalid("that field is not in this deck");
    if (kept.has(field.id)) throw invalid("a field is listed twice");
    kept.add(field.id);
  }

  const remove = db.prepare("DELETE FROM deck_field WHERE id = ?");
  for (const id of existing) if (!kept.has(id)) remove.run(id);
  const update = db.prepare("UPDATE deck_field SET name = ?, position = ? WHERE id = ?");
  const insert = db.prepare(
    "INSERT INTO deck_field (deck_id, name, position, shown_first) VALUES (?, ?, ?, 0)",
  );
  wanted.forEach((field, i) => {
    if (field.id === null) insert.run(deckId, names[i], i + 1);
    else update.run(names[i], i + 1, field.id);
  });
  ensureShownFirst(db, deckId);
}

/** Training needs something to ask with: falls back to the first field. */
function ensureShownFirst(db: Db, deckId: number): void {
  db.prepare(
    `UPDATE deck_field SET shown_first = 1
     WHERE id = (SELECT id FROM deck_field WHERE deck_id = :deck ORDER BY position LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM deck_field WHERE deck_id = :deck AND shown_first = 1)`,
  ).run({ deck: deckId });
}

/** Remembers which fields training asks with for a deck. */
export function set_shown_first(db: Db, args: Args): DeckField[] {
  const deckId = int(args, "deckId");
  const ids = new Set(intArray(args, "fieldIds"));
  const fields = deckFields(db, deckId);
  if (fields.length === 0) throw invalid("that deck has no fields");
  if (ids.size === 0) throw invalid("pick at least one field to show first");
  for (const id of ids) {
    if (!fields.some((field) => field.id === id)) throw invalid("that field is not in this deck");
  }
  const update = db.prepare("UPDATE deck_field SET shown_first = ? WHERE id = ?");
  for (const field of fields) update.run(ids.has(field.id) ? 1 : 0, field.id);
  return deckFields(db, deckId);
}

/**
 * Fills in `fields` on cards read from the database: every field of the
 * card's deck, in order, with the card's value for it ("" when it has none).
 */
export function attachFields<T extends { id: number; deckId: number; fields?: CardField[] }>(
  db: Db,
  cards: T[],
): (T & { fields: CardField[] })[] {
  const byDeck = new Map<number, DeckField[]>();
  for (const card of cards) {
    if (!byDeck.has(card.deckId)) byDeck.set(card.deckId, deckFields(db, card.deckId));
  }
  const values = new Map<string, string>();
  if (cards.length > 0) {
    // Card ids come straight from the database, so they are safe to inline.
    const rows = db
      .prepare(
        `SELECT card_id AS cardId, field_id AS fieldId, value FROM card_value
         WHERE card_id IN (${cards.map((card) => Number(card.id)).join(",")})`,
      )
      .all() as { cardId: number; fieldId: number; value: string }[];
    for (const row of rows) values.set(`${row.cardId}:${row.fieldId}`, row.value);
  }
  for (const card of cards) {
    card.fields = (byDeck.get(card.deckId) ?? []).map((field) => ({
      fieldId: field.id,
      name: field.name,
      value: values.get(`${card.id}:${field.id}`) ?? "",
      shownFirst: field.shownFirst,
    }));
  }
  return cards as (T & { fields: CardField[] })[];
}

/**
 * Reads a `values` argument: an object from field id to text. Fields of the
 * deck that it leaves out end up empty.
 */
export function valuesArg(db: Db, args: Args, deckId: number): Map<number, string> {
  const value = args.values;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("missing or invalid argument `values` (expected an object of field values)");
  }
  const fields = new Set(deckFields(db, deckId).map((field) => field.id));
  const result = new Map<number, string>();
  for (const [key, text] of Object.entries(value as Args)) {
    const id = Number(key);
    if (!fields.has(id)) throw invalid("that field is not in this deck");
    if (typeof text !== "string") throw invalid("field values must be text");
    result.set(id, text);
  }
  if (![...result.values()].some((text) => text.trim())) {
    throw invalid("fill in at least one field");
  }
  return result;
}

/** Replaces a card's values, storing only the non-empty ones. */
export function writeValues(db: Db, cardId: number, values: Map<number, string>): void {
  db.prepare("DELETE FROM card_value WHERE card_id = ?").run(cardId);
  const insert = db.prepare("INSERT INTO card_value (card_id, field_id, value) VALUES (?, ?, ?)");
  for (const [fieldId, text] of values) {
    if (text.trim()) insert.run(cardId, fieldId, text.trim());
  }
}
