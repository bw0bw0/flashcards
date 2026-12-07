import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { api } from "../api";
import { joinValues, splitCard } from "../cards";
import { CardEditor } from "../components/CardEditor";
import { ExportDialog, ImportDialog } from "../components/ImportDialog";
import { Field, Modal } from "../components/Modal";
import { ErrorBanner, Screen } from "../components/Screen";
import { RangeFields } from "../components/SelectionPicker";
import { StoryPromptDialog } from "../components/StoryPromptDialog";
import { useAction, useLoader } from "../hooks";
import type { Card, Deck } from "../types";
import { DeckModal } from "./DecksPage";

type Dialog = "edit" | "import" | "export" | "story" | "train" | "new-card" | null;

interface Props {
  deck: Deck;
  reloadDeck: () => Promise<void>;
}

export function NormalDeckView({ deck, reloadDeck }: Props) {
  const navigate = useNavigate();
  const cards = useLoader(() => api.listCards(deck.id), [deck.id]);
  const categories = useLoader(() => api.listCategories(), []);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editing, setEditing] = useState<Card | null>(null);
  const action = useAction();

  async function reload() {
    await Promise.all([cards.reload(), reloadDeck()]);
  }

  async function move(card: Card, delta: number) {
    await action.run(() => api.moveCard(card.id, card.index + delta));
    await cards.reload();
  }

  const list = cards.data ?? [];

  return (
    <Screen
      title={deck.name}
      subtitle={deck.categoryName ?? "No category"}
      back
      actions={
        <>
          <button className="icon-btn" onClick={() => setDialog("edit")} aria-label="Edit deck">
            ✎
          </button>
          <button
            className="icon-btn"
            aria-label="Delete deck"
            onClick={async () => {
              if (!confirm(`Delete "${deck.name}" and all ${deck.cardCount} of its cards?`)) {
                return;
              }
              await action.run(() => api.deleteDeck(deck.id));
              navigate("/");
            }}
          >
            🗑
          </button>
        </>
      }
    >
      <ErrorBanner message={cards.error ?? action.error} />

      <div className="row wrap">
        <button
          className="btn primary"
          onClick={() => setDialog("train")}
          disabled={list.length === 0}
        >
          Train
        </button>
        <button className="btn" onClick={() => setDialog("story")}>
          Prompt a story
        </button>
        <button className="btn ghost" onClick={() => setDialog("import")}>
          Import
        </button>
        <button
          className="btn ghost"
          onClick={() => setDialog("export")}
          disabled={list.length === 0}
        >
          Export
        </button>
      </div>

      <div className="section-title">
        <span>{list.length} cards</span>
        <button className="btn small" onClick={() => setDialog("new-card")}>
          Add card
        </button>
      </div>

      {list.length === 0 && !cards.loading && (
        <div className="empty">
          This deck is empty.
          <br />
          Add cards one by one, or import them as JSON.
        </div>
      )}

      <div className="deck-list">
        {list.map((card) => {
          const { question, answer } = splitCard(card);
          return (
          <div key={card.id} className="card-row">
            <span className="idx">{card.index}</span>
            <div className="body" onClick={() => setEditing(card)}>
              <div className="front">{joinValues(question)}</div>
              {answer.length > 0 && <div className="back">{joinValues(answer)}</div>}
              <div className="flags">
                {card.comment && <span className="badge">note</span>}
                {card.story && <span className="badge sr">story</span>}
              </div>
            </div>
            <button
              className="icon-btn"
              aria-label="Move up"
              disabled={card.index === 1}
              onClick={() => move(card, -1)}
            >
              ↑
            </button>
            <button
              className="icon-btn"
              aria-label="Move down"
              disabled={card.index === list.length}
              onClick={() => move(card, 1)}
            >
              ↓
            </button>
          </div>
          );
        })}
      </div>

      {dialog === "edit" && (
        <DeckModal
          deck={deck}
          categories={categories.data ?? []}
          onClose={() => setDialog(null)}
          onSaved={reloadDeck}
        />
      )}
      {dialog === "import" && (
        <ImportDialog
          deck={deck}
          onClose={() => setDialog(null)}
          onImported={reload}
        />
      )}
      {dialog === "export" && (
        <ExportDialog deckId={deck.id} onClose={() => setDialog(null)} />
      )}
      {dialog === "story" && (
        <StoryPromptDialog
          deck={deck}
          onClose={() => setDialog(null)}
          onApplied={reload}
        />
      )}
      {dialog === "train" && (
        <TrainRangeDialog deck={deck} onClose={() => setDialog(null)} onSaved={reloadDeck} />
      )}
      {(dialog === "new-card" || editing) && (
        <CardEditor
          deck={deck}
          card={editing ?? undefined}
          onClose={() => {
            setDialog(null);
            setEditing(null);
          }}
          onSaved={reload}
        />
      )}
    </Screen>
  );
}

/**
 * Picks the slice a story session walks through, and the fields it asks
 * with, before starting it. The fields picked become the deck's default.
 */
function TrainRangeDialog({
  deck,
  onClose,
  onSaved,
}: {
  deck: Deck;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [fromIndex, setFromIndex] = useState<number | null>(null);
  const [toIndex, setToIndex] = useState<number | null>(null);
  const [shuffle, setShuffle] = useState(false);
  const [shownFirst, setShownFirst] = useState<Set<number>>(
    () => new Set(deck.fields.filter((field) => field.shownFirst).map((field) => field.id)),
  );
  const action = useAction();

  async function start() {
    const ids = deck.fields.filter((field) => shownFirst.has(field.id)).map((field) => field.id);
    const changed = deck.fields.some((field) => field.shownFirst !== shownFirst.has(field.id));
    if (changed) {
      if (!(await action.run(() => api.setShownFirst(deck.id, ids)))) return;
      await onSaved();
    }
    const query = new URLSearchParams();
    if (fromIndex !== null) query.set("from", String(fromIndex));
    if (toIndex !== null) query.set("to", String(toIndex));
    if (shuffle) query.set("shuffle", "1");
    query.set("first", ids.join(","));
    navigate(`/deck/${deck.id}/story?${query.toString()}`);
  }

  function toggle(id: number, on: boolean) {
    setShownFirst((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <Modal
      title="Train"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={start}
            disabled={action.busy || shownFirst.size === 0}
          >
            Start
          </button>
        </>
      }
    >
      <ErrorBanner message={action.error} />
      <div className="notice">
        Story mode walks through the deck in order, one card at a time.
      </div>
      <Field label={`Cards (of ${deck.cardCount}, blank means all)`}>
        <RangeFields
          fromIndex={fromIndex}
          toIndex={toIndex}
          onChange={(key, raw) => {
            const parsed = raw.trim() === "" ? null : Number(raw);
            const value = Number.isFinite(parsed) ? parsed : null;
            if (key === "fromIndex") setFromIndex(value);
            else setToIndex(value);
          }}
        />
      </Field>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={shuffle}
          onChange={(event) => setShuffle(event.target.checked)}
        />
        Shuffle the order
      </label>
      <div className="field">
        <span>Show first</span>
        {deck.fields.map((field) => (
          <label key={field.id} className="checkbox">
            <input
              type="checkbox"
              checked={shownFirst.has(field.id)}
              onChange={(event) => toggle(field.id, event.target.checked)}
            />
            {field.name}
          </label>
        ))}
      </div>
    </Modal>
  );
}
