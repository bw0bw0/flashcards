import { bool, int, optStr, selection, str, type Args, type CardSelection } from "../args.ts";
import { invalid, transaction, type Db } from "../db.ts";
import { requireKind } from "./decks.ts";
import { attachFields, deckFields, valuesArg, writeValues, type CardField } from "./fields.ts";

export interface Card {
  id: number;
  deckId: number;
  /** Position of the card inside its deck, 1-based. */
  index: number;
  /** One entry per field of the deck, in the deck's order. */
  fields: CardField[];
  comment: string;
  story: string;
}

export const CARD_SELECT =
  "SELECT id, deck_id AS deckId, idx AS \"index\", comment, story FROM card";

function read(db: Db, id: number): Card {
  const row = db.prepare(`${CARD_SELECT} WHERE id = ?`).get(id);
  if (!row) throw invalid("card not found");
  return attachFields(db, [row as unknown as Card])[0];
}

function cardsOfDeck(db: Db, deckId: number): Card[] {
  return attachFields(
    db,
    db.prepare(`${CARD_SELECT} WHERE deck_id = ? ORDER BY idx`).all(deckId) as unknown as Card[],
  );
}

/** Resolves a whole-deck or sliced selection into the cards it covers. */
export function cardsInSelection(db: Db, sel: CardSelection): Card[] {
  const from = sel.fromIndex ?? Number.MIN_SAFE_INTEGER;
  const to = sel.toIndex ?? Number.MAX_SAFE_INTEGER;
  if (from > to) throw invalid("slice starts after it ends");
  return attachFields(
    db,
    db
      .prepare(`${CARD_SELECT} WHERE deck_id = ? AND idx BETWEEN ? AND ? ORDER BY idx`)
      .all(sel.deckId, from, to) as unknown as Card[],
  );
}

/**
 * Renumbers a deck's cards 1..n, keeping their current order. Called after
 * anything that can leave gaps.
 */
export function renumber(db: Db, deckId: number): void {
  db.prepare(
    `WITH ordered AS (
         SELECT id, ROW_NUMBER() OVER (ORDER BY idx, id) AS position
         FROM card WHERE deck_id = :deck
     )
     UPDATE card SET idx = (SELECT position FROM ordered WHERE ordered.id = card.id)
     WHERE deck_id = :deck`,
  ).run({ deck: deckId });
}

export function list_cards(db: Db, args: Args): Card[] {
  return cardsOfDeck(db, int(args, "deckId"));
}

/** The cards a story session walks through: a whole deck or a slice of one. */
export function list_selection(db: Db, args: Args): Card[] {
  return cardsInSelection(db, selection(args, "selection"));
}

/** `values` maps field ids to text; at least one must be filled in. */
export function create_card(db: Db, args: Args): Card {
  const deckId = int(args, "deckId");
  requireKind(db, deckId, "normal");
  const values = valuesArg(db, args, deckId);
  return transaction(db, () => {
    const { idx } = db
      .prepare("SELECT COALESCE(MAX(idx), 0) + 1 AS idx FROM card WHERE deck_id = ?")
      .get(deckId) as { idx: number };
    const result = db
      .prepare(`INSERT INTO card (deck_id, idx, comment, story) VALUES (?, ?, ?, ?)`)
      .run(deckId, idx, optStr(args, "comment") ?? "", optStr(args, "story") ?? "");
    const id = Number(result.lastInsertRowid);
    writeValues(db, id, values);
    return read(db, id);
  });
}

export function update_card(db: Db, args: Args): Card {
  const id = int(args, "id");
  const row = db.prepare("SELECT deck_id FROM card WHERE id = ?").get(id) as
    | { deck_id: number }
    | undefined;
  if (!row) throw invalid("card not found");
  const values = valuesArg(db, args, row.deck_id);
  return transaction(db, () => {
    db.prepare("UPDATE card SET comment = ?, story = ? WHERE id = ?").run(
      optStr(args, "comment") ?? "",
      optStr(args, "story") ?? "",
      id,
    );
    writeValues(db, id, values);
    return read(db, id);
  });
}

export function delete_card(db: Db, args: Args): null {
  const id = int(args, "id");
  const row = db.prepare("SELECT deck_id FROM card WHERE id = ?").get(id) as
    | { deck_id: number }
    | undefined;
  if (!row) throw invalid("card not found");
  db.prepare("DELETE FROM card WHERE id = ?").run(id);
  renumber(db, row.deck_id);
  return null;
}

/** Moves a card to a new 1-based position within its deck, returning the deck. */
export function moveWithinDeck(db: Db, id: number, toIndex: number): number {
  const row = db.prepare("SELECT deck_id, idx FROM card WHERE id = ?").get(id) as
    | { deck_id: number; idx: number }
    | undefined;
  if (!row) throw invalid("card not found");
  const { deck_id: deckId, idx: current } = row;
  const { count } = db
    .prepare("SELECT COUNT(*) AS count FROM card WHERE deck_id = ?")
    .get(deckId) as { count: number };
  const target = Math.min(Math.max(toIndex, 1), Math.max(count, 1));
  if (target !== current) {
    // Shift the cards between the old and the new position by one, then
    // drop the moved card into the gap it leaves.
    if (target < current) {
      db.prepare(
        "UPDATE card SET idx = idx + 1 WHERE deck_id = ? AND idx >= ? AND idx < ?",
      ).run(deckId, target, current);
    } else {
      db.prepare(
        "UPDATE card SET idx = idx - 1 WHERE deck_id = ? AND idx > ? AND idx <= ?",
      ).run(deckId, current, target);
    }
    db.prepare("UPDATE card SET idx = ? WHERE id = ?").run(target, id);
  }
  renumber(db, deckId);
  return deckId;
}

export function move_card(db: Db, args: Args): Card[] {
  const deckId = moveWithinDeck(db, int(args, "id"), int(args, "toIndex"));
  return cardsOfDeck(db, deckId);
}

/** Strips a markdown code fence, which is what an LLM usually wraps JSON in. */
export function stripFence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  // Drop the (optional) language tag on the opening fence.
  const newline = trimmed.indexOf("\n", 3);
  const rest = newline === -1 ? "" : trimmed.slice(newline + 1);
  const end = rest.trimEnd();
  return (end.endsWith("```") ? end.slice(0, -3) : rest).trim();
}

/**
 * Accepts a bare array, or an object with a `cards` key holding one. Shared
 * with the story reply parser, which LLMs wrap the same way.
 */
export function extractArray(text: string): unknown[] {
  let value: unknown;
  try {
    value = JSON.parse(stripFence(text));
  } catch (error) {
    throw invalid(`that is not valid JSON: ${(error as Error).message}`);
  }
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null) {
    const cards = (value as Record<string, unknown>).cards;
    if (Array.isArray(cards)) return cards;
    throw invalid("expected a JSON array, or an object with a `cards` array");
  }
  throw invalid("expected a JSON array of cards");
}

/**
 * Reads one field of an imported card, accepting its aliases. Keys match
 * without regard to case. Returns `undefined` when the entry is unusable
 * (several aliases at once, or not a string), so the card is skipped.
 */
function aliasedField(item: Record<string, unknown>, names: string[]): string | undefined {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const present = Object.keys(item).filter((key) => wanted.has(key.toLowerCase()));
  if (present.length === 0) return "";
  if (present.length > 1) return undefined;
  const value = item[present[0]];
  return typeof value === "string" ? value : undefined;
}

/**
 * The keys an import accepts for each field of a deck: its name, and for the
 * first two fields the old front/back names and their aliases.
 */
function importKeys(names: string[]): string[][] {
  const aliases = [
    ["front", "term", "question"],
    ["back", "definition", "answer"],
  ];
  return names.map((name, i) => [name, ...(aliases[i] ?? [])]);
}

export interface ImportResult {
  imported: number;
  skipped: number;
  total: number;
}

/**
 * Imports cards into a normal deck. Each entry is keyed by field name (see
 * `importKeys`). Cards are numbered in the order they appear, continuing from
 * the end of the deck unless `replace` is set.
 */
export function import_cards(db: Db, args: Args): ImportResult {
  const deckId = int(args, "deckId");
  const replace = bool(args, "replace");
  const items = extractArray(str(args, "json"));
  requireKind(db, deckId, "normal");
  const fields = deckFields(db, deckId);
  const keys = importKeys(fields.map((field) => field.name));

  const { imported, skipped } = transaction(db, () => {
    if (replace) db.prepare("DELETE FROM card WHERE deck_id = ?").run(deckId);
    let { idx } = db
      .prepare("SELECT COALESCE(MAX(idx), 0) AS idx FROM card WHERE deck_id = ?")
      .get(deckId) as { idx: number };
    const insert = db.prepare(`INSERT INTO card (deck_id, idx, comment, story) VALUES (?, ?, ?, ?)`);
    let imported = 0;
    let skipped = 0;
    for (const item of items) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        skipped++;
        continue;
      }
      const entry = item as Record<string, unknown>;
      const texts = keys.map((names) => aliasedField(entry, names));
      const comment = aliasedField(entry, ["comment", "note", "notes"]);
      const story = aliasedField(entry, ["story"]);
      if (
        texts.some((text) => text === undefined) ||
        comment === undefined ||
        story === undefined ||
        !texts.some((text) => text!.trim())
      ) {
        skipped++;
        continue;
      }
      idx++;
      const result = insert.run(deckId, idx, comment.trim(), story.trim());
      writeValues(
        db,
        Number(result.lastInsertRowid),
        new Map(fields.map((field, i) => [field.id, texts[i]!])),
      );
      imported++;
    }
    return { imported, skipped };
  });
  renumber(db, deckId);
  const { total } = db
    .prepare("SELECT COUNT(*) AS total FROM card WHERE deck_id = ?")
    .get(deckId) as { total: number };
  return { imported, skipped, total };
}

/** Exports a deck in the same shape `import_cards` accepts. */
export function export_cards(db: Db, args: Args): string {
  const cards = cardsOfDeck(db, int(args, "deckId"));
  return JSON.stringify(
    cards.map((card) => ({
      index: card.index,
      ...Object.fromEntries(card.fields.map((field) => [field.name, field.value])),
      comment: card.comment,
      story: card.story,
    })),
    null,
    2,
  );
}
