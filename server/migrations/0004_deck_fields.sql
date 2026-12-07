-- Cards no longer have a fixed front and back. Each normal deck lists its own
-- fields (e.g. English, Kana, Kanji), every card of the deck has a value for
-- each of them, and training asks with whichever fields are `shown_first`.
-- Existing decks become two fields, Front and Back, asked with the front as
-- before.
CREATE TABLE deck_field (
    id          INTEGER PRIMARY KEY,
    deck_id     INTEGER NOT NULL REFERENCES deck(id) ON DELETE CASCADE,
    name        TEXT    NOT NULL,
    position    INTEGER NOT NULL,
    shown_first INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX deck_field_deck ON deck_field(deck_id, position);

-- Only non-empty values are stored; a missing row is an empty value.
CREATE TABLE card_value (
    card_id  INTEGER NOT NULL REFERENCES card(id) ON DELETE CASCADE,
    field_id INTEGER NOT NULL REFERENCES deck_field(id) ON DELETE CASCADE,
    value    TEXT    NOT NULL,
    PRIMARY KEY (card_id, field_id)
) WITHOUT ROWID;

CREATE INDEX card_value_field ON card_value(field_id);

INSERT INTO deck_field (deck_id, name, position, shown_first)
SELECT id, 'Front', 1, 1 FROM deck WHERE kind = 'normal';
INSERT INTO deck_field (deck_id, name, position, shown_first)
SELECT id, 'Back', 2, 0 FROM deck WHERE kind = 'normal';

INSERT INTO card_value (card_id, field_id, value)
SELECT k.id, f.id, k.front
FROM card k JOIN deck_field f ON f.deck_id = k.deck_id AND f.position = 1
WHERE k.front <> '';
INSERT INTO card_value (card_id, field_id, value)
SELECT k.id, f.id, k.back
FROM card k JOIN deck_field f ON f.deck_id = k.deck_id AND f.position = 2
WHERE k.back <> '';

ALTER TABLE card DROP COLUMN front;
ALTER TABLE card DROP COLUMN back;
