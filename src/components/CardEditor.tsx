import { useState } from "react";

import { api } from "../api";
import { useAction } from "../hooks";
import type { Card, Deck, FieldValues } from "../types";
import { Field, Modal } from "./Modal";
import { ErrorBanner } from "./Screen";

interface Props {
  deck: Deck;
  /** Omitted when adding a new card. */
  card?: Card;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function CardEditor({ deck, card, onClose, onSaved }: Props) {
  const [values, setValues] = useState<FieldValues>(() =>
    Object.fromEntries(
      deck.fields.map((field) => [
        field.id,
        card?.fields.find((value) => value.fieldId === field.id)?.value ?? "",
      ]),
    ),
  );
  const [comment, setComment] = useState(card?.comment ?? "");
  const [story, setStory] = useState(card?.story ?? "");
  const action = useAction();

  async function save() {
    const saved = await action.run(() =>
      card
        ? api.updateCard(card.id, values, comment, story)
        : api.createCard(deck.id, values, comment, story),
    );
    if (!saved) return;
    await onSaved();
    onClose();
  }

  return (
    <Modal
      title={card ? `Card ${card.index}` : "New card"}
      onClose={onClose}
      footer={
        <>
          {card && (
            <button
              className="btn danger"
              onClick={async () => {
                if (!confirm("Delete this card?")) return;
                const done = await action.run(() => api.deleteCard(card.id));
                if (done === undefined) return;
                await onSaved();
                onClose();
              }}
            >
              Delete
            </button>
          )}
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={action.busy}>
            Save
          </button>
        </>
      }
    >
      <ErrorBanner message={action.error} />
      {deck.fields.map((field, i) => (
        <Field key={field.id} label={field.name}>
          <input
            type="text"
            value={values[field.id] ?? ""}
            autoFocus={i === 0}
            onChange={(event) =>
              setValues((current) => ({ ...current, [field.id]: event.target.value }))
            }
          />
        </Field>
      ))}
      <Field label="Comment">
        <textarea
          value={comment}
          rows={2}
          onChange={(event) => setComment(event.target.value)}
        />
      </Field>
      <Field label="Story">
        <textarea
          value={story}
          rows={4}
          onChange={(event) => setStory(event.target.value)}
        />
      </Field>
    </Modal>
  );
}
