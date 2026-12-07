import type { Card } from "../types";

interface Props {
  card: Card;
  revealed: boolean;
  /** Ask with the back and answer with the front. */
  reversed?: boolean;
  onReveal: () => void;
}

/**
 * The card as the user sees it while training: the front alone until it is
 * revealed, then the back, the comment and the story. Reversed, the back is
 * asked and the front is the answer (a card without a back still shows its
 * front).
 */
export function CardFace({ card, revealed, reversed = false, onReveal }: Props) {
  const [question, answer] =
    reversed && card.back ? [card.back, card.front] : [card.front, card.back];
  return (
    <div
      className="flashcard"
      onClick={() => {
        if (!revealed) onReveal();
      }}
    >
      <div className="face">{question}</div>

      {revealed ? (
        <>
          {answer && (
            <>
              <div className="divider" />
              <div className="answer">{answer}</div>
            </>
          )}
          {card.comment && <div className="comment">{card.comment}</div>}
          {card.story && <div className="story">{card.story}</div>}
        </>
      ) : (
        <div className="hint">Tap the card to reveal</div>
      )}
    </div>
  );
}
