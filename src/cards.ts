import type { Card, CardField } from "./types";

/**
 * Splits a card into what training asks with and what it reveals, leaving
 * out empty fields. `shownFirst` (field ids) overrides the deck's choice. A
 * card whose shown-first fields are all empty asks with its first filled-in
 * field instead, so nothing is ever asked with a blank card.
 */
export function splitCard(
  card: Card,
  shownFirst?: ReadonlySet<number>,
): { question: CardField[]; answer: CardField[] } {
  const first = (field: CardField) =>
    shownFirst ? shownFirst.has(field.fieldId) : field.shownFirst;
  const filled = card.fields.filter((field) => field.value);
  const question = filled.filter(first);
  const answer = filled.filter((field) => !first(field));
  if (question.length === 0 && answer.length > 0) question.push(answer.shift()!);
  return { question, answer };
}

/** Field values joined for a one-line summary. */
export function joinValues(fields: CardField[]): string {
  return fields.map((field) => field.value).join(" · ");
}
