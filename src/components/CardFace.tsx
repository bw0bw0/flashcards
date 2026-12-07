import { splitCard } from "../cards";
import type { Card } from "../types";

interface Props {
  card: Card;
  revealed: boolean;
  /** Field ids to ask with; the deck's choice when left out. */
  shownFirst?: ReadonlySet<number>;
  onReveal: () => void;
}

/**
 * The card as the user sees it while training: the fields it asks with until
 * it is revealed, then the other fields, the comment and the story.
 */
export function CardFace({ card, revealed, shownFirst, onReveal }: Props) {
  const { question, answer } = splitCard(card, shownFirst);
  // With several fields to reveal, say which is which.
  const labelled = answer.length > 1;
  return (
    <div
      className="flashcard"
      onClick={() => {
        if (!revealed) onReveal();
      }}
    >
      {question.map((field) => (
        <div key={field.fieldId} className="face">
          {field.value}
        </div>
      ))}

      {revealed ? (
        <>
          {answer.length > 0 && <div className="divider" />}
          {answer.map((field) => (
            <div key={field.fieldId} className="answer">
              {labelled && <span className="field-name">{field.name}</span>}
              {field.value}
            </div>
          ))}
          {card.comment && <div className="comment">{card.comment}</div>}
          {card.story && <div className="story">{card.story}</div>}
        </>
      ) : (
        <div className="hint">Tap the card to reveal</div>
      )}
    </div>
  );
}
