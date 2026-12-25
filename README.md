# Chess Trainer

Learn the London System with Stockfish as your teacher.

![A solved position in the trainer, with the winning move explained](docs/screenshot.jpg)

**Learn and practice**

- Play d4, Bf4, e3 and Nf3, with the reason for each move.
- Then move for both White and Black. After every move you get an accuracy score, a better move if there was one, and an explanation.
- Ask for the best moves for either side, take moves back and try other ideas.

Arrows on the board show the better move (green) and what it attacks (red).

**Win material**

- 147 positions where a natural Black reply goes wrong. Find the move that punishes it, and keep playing against Stockfish's best defence until the material is won. Then watch the line again or explore from there.

It works as an app on its own, and as a skill for Claude.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```
git clone https://github.com/aryanpatel08-git/chess-trainer.git
cd chess-trainer
npm install
npm run dev
```

Then open http://localhost:5173.

## Use it as a skill

Put this folder in your Claude skills folder as `chess-trainer` (for Claude Code, that's `~/.claude/skills/chess-trainer`) and run `npm install` in it. Then ask Claude something like "open the chess trainer" or "what's wrong with 3...Qb6 here?"

## How moves are graded

Stockfish searches the position 15 moves deep (counting each side's move) and compares your move with its first choice. Accuracy uses Lichess's formula, based on how much of your winning chance the move gives away.

Stockfish gives scores and lines, not reasons. The explanations are put together from what happens in its lines, plus a set of written London ideas in `src/coach/notes.ts`. They can miss subtle positional reasons.

## Where the positions come from

Candidates came from Gemini and from `scripts/find-positions.ts`, which searches ordinary London positions with Stockfish. `scripts/vet-positions.ts` then checked each one with Stockfish at depth 18. A position is kept only if every move is legal, White wins at least a pawn or mates, and Black's last move caused it. They are typical mistakes, not ranked by how often they are played.

To add more, write one per line as `Name | moves ending with Black's mistake`, then:

```
node scripts/vet-positions.ts candidates.txt > report.json
node scripts/build-positions.ts report.json
node scripts/cut-lines.ts
```

`build-positions.ts` replaces the whole list, so pass it every report you want to keep. `cut-lines.ts` then ends each line where the material is safely won.

## Built with

[Stockfish.js](https://github.com/nmrugg/stockfish.js), [chess.js](https://github.com/jhlywa/chess.js) and [chessground](https://github.com/lichess-org/chessground).

## License

[GPL-3.0](LICENSE), the same license Stockfish and chessground use.
