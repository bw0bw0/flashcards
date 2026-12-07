import { useState } from "react";

import { api, copyToClipboard, pasteFromClipboard } from "../api";
import { useAction, useLoader } from "../hooks";
import type { Deck, ImportResult } from "../types";
import { Modal } from "./Modal";
import { ErrorBanner } from "./Screen";

/** A two-card example keyed by the deck's own field names. */
function example(deck: Deck): string {
  const samples = [
    ["dog", "いぬ", "犬", "inu"],
    ["cat", "ねこ", "猫", "neko"],
  ];
  const lines = samples.map((sample) => {
    const entry: Record<string, string> = {};
    deck.fields.forEach((field, i) => (entry[field.name] = sample[i] ?? "…"));
    entry.comment = sample[3];
    return `  ${JSON.stringify(entry).replace(/,"/g, ', "').replace(/":/g, '": ')}`;
  });
  return `[\n${lines.join(",\n")}\n]`;
}

interface Props {
  deck: Deck;
  onClose: () => void;
  onImported: () => Promise<void>;
}

export function ImportDialog({ deck, onClose, onImported }: Props) {
  const deckId = deck.id;
  const [json, setJson] = useState("");
  const [replace, setReplace] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const action = useAction();

  async function run() {
    const imported = await action.run(() => api.importCards(deckId, json, replace));
    if (!imported) return;
    setResult(imported);
    await onImported();
  }

  return (
    <Modal
      title="Import cards"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn ghost"
            onClick={async () => setJson(await pasteFromClipboard())}
          >
            Paste
          </button>
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
          <button
            className="btn primary"
            onClick={run}
            disabled={action.busy || json.trim() === ""}
          >
            Import
          </button>
        </>
      }
    >
      <ErrorBanner message={action.error} />
      <div className="notice">
        A JSON array of objects with one key per field of the deck (
        {deck.fields.map((field, i) => (
          <span key={field.id}>
            {i > 0 && ", "}
            <code>{field.name}</code>
          </span>
        ))}
        ), and optionally <code>comment</code> and <code>story</code>. Fields
        left out stay empty. <code>front</code> and <code>back</code> also work
        for the first two fields. Cards are numbered in the order they appear.
      </div>
      <textarea
        className="mono"
        rows={10}
        value={json}
        placeholder={example(deck)}
        onChange={(event) => setJson(event.target.value)}
      />
      <label className="checkbox">
        <input
          type="checkbox"
          checked={replace}
          onChange={(event) => setReplace(event.target.checked)}
        />
        Replace the cards already in this deck
      </label>
      {result && (
        <div className="notice">
          Imported {result.imported} cards
          {result.skipped > 0 && `, skipped ${result.skipped} that were empty or malformed`}. The
          deck now has {result.total}.
        </div>
      )}
    </Modal>
  );
}

export function ExportDialog({
  deckId,
  onClose,
}: {
  deckId: number;
  onClose: () => void;
}) {
  const json = useLoader(() => api.exportCards(deckId), [deckId]);
  const [copied, setCopied] = useState(false);

  return (
    <Modal
      title="Export cards"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn primary"
            onClick={async () => {
              await copyToClipboard(json.data ?? "");
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <ErrorBanner message={json.error} />
      <textarea className="mono" rows={14} value={json.data ?? ""} readOnly />
    </Modal>
  );
}
