# Chapter file

A chapter file holds one chapter of a book: its lesson notes, the lesson's diagrams, and the positions of its test. It is written on your own machine, checked there, and imported on the **Book** page. The app stores it under your account only.

Chapter files are private. Keep them in the `content/` folder, which git ignores; book content never goes into this repository. The example below uses made-up positions and is also the file the tests read: [`chapter-file.example.json`](chapter-file.example.json).

## Checking and importing

```sh
pnpm check-chapter content/chapter-01.json
```

The check reads the file exactly as the import does. A file with problems is not imported; warnings do not stop an import.

Several files can be chosen at once. Importing a chapter again updates it. Positions are matched by their label, so they keep their attempts and review cards. A position that the new file no longer has is removed together with its attempts.

## Format

The file is JSON.

| Field | Required | Meaning |
| --- | --- | --- |
| `format` | yes | Always `1` |
| `course.key` | yes | Stable short name of the book; every chapter file of one book uses the same key |
| `course.title` | yes | The book's title as shown in the app |
| `chapter.number` | yes | Position in the book, from 1; a final test takes the number after the last chapter |
| `chapter.title` | yes | Chapter title |
| `chapter.area` | no | `tactics`, `positional`, `strategy`, `calculation`, `opening` or `endgame`; left out for a final test |
| `chapter.pages` | no | First and last page, e.g. `[7, 14]` |
| `chapter.scoring` | no | `max`, `excellent`, `good` and `pass`: the most points of the test and the points needed for each result |
| `chapter.lesson` | no | List of sections, see below |
| `chapter.diagrams` | no | The lesson's positions |
| `chapter.exercises` | no | The test's positions |

A lesson section:

| Field | Required | Meaning |
| --- | --- | --- |
| `heading` | yes | Title of the section |
| `notes` | no | Your notes in plain text; an empty line starts a new paragraph |
| `diagrams` | no | Labels of the diagrams that belong to the section, in order |

A diagram or exercise:

| Field | Required | Meaning |
| --- | --- | --- |
| `label` | yes | The name the book gives the position, e.g. `1-4`; unique among the diagrams and among the exercises |
| `fen` | yes | The position as FEN, including the side to move |
| `stars` | exercises | The most points the position is worth |
| `solution` | exercises | The solution as PGN movetext from the position |
| `page` | no | Page in the book |
| `verified` | no | `true` once the position has been compared with the book. Left out, an import keeps what the app has stored |

## Solutions

A solution is PGN movetext: moves in English notation, variations in parentheses, comments in braces. Move numbers are optional. Castling is written with the letter O (`O-O`).

- A comment before the first move is the question or hint shown with the position.
- Points are written as a comment tag after the move that earns them: `{[%pts 1]}`. The points along the main line should add up to the stars.

```
1.Rd7 {[%pts 1]} (1.Rd8+? Kh7 {leads nowhere}) 1...Kf8 2.Rd8# {[%pts 1]}
```

## What the check finds

- A position that is not legal, such as a missing king.
- A solution move that cannot be played, in the main line or a variation. This also catches a diagram entered with the wrong side to move or a piece on the wrong square, as long as the solution touches it.
- A word in a solution that is not a move.
- A test position without a solution, a label used twice, a lesson section naming a diagram that is not in the file.
- As warnings: a written capture, check or mate mark (`x`, `+`, `#`) that does not fit the position, points on a main line that differ from the stars, and stars that do not add up to the scoring table's maximum. Copy the marks as the book prints them: a mark that does not fit is the trace of a piece on the wrong square.

It cannot find a piece on a wrong square that the solution never touches. Those are found by comparing the position with the book, which is what `verified` records.
