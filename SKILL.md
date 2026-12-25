---
name: chess-trainer
description: Teach the London System with real Stockfish analysis. Use when the user wants to learn or practise the London, open the chess trainer, have an opening move graded or explained, drill how to punish Black's common mistakes, or explore good replies for White or Black.
---

# Chess Trainer

A local board app plus a command-line analyzer. Both use the real Stockfish engine and the same grading code. The only opening so far is the London System.

## Setup

Needs Node.js 22.18 or newer. From this skill's folder, once:

```
npm install
```

This also downloads Stockfish and copies it into `public/stockfish/`.

## Open the board

Run `npm run dev` in the background and give the user the address it prints (normally http://localhost:5173).

The start menu has two modes:

- **Learn and practice** (`#learn`): the four London moves (d4, Bf4, e3, Nf3), then free play for both sides. Every move gets an accuracy score, a better move when there is one, and an explanation.
- **Win material** (`#positions`): 147 positions where Black has just made a natural mistake. The user finds the winning move and plays on, with Black answering, until the material is won or it is mate.

## Coach in chat

When the user asks about a move or position, run the analyzer with every move from the start of the game:

```
node scripts/analyze.ts "1. d4 d5 2. Bf4 c5 3. e3 Qb6"
```

It prints JSON: `reviews` grades the last move (add `--all` for every move) and `nextIdeas` lists the best moves for the side to play. Scores are from White's point of view, in pawns. `+M3` means White mates in 3.

Then explain it to the user:

1. **Never judge a move from memory.** Take scores, best moves and lines only from the analyzer. If it fails, say so.
2. Start with the verdict and accuracy, then the reason, then the better move and what it does.
3. Build the reason from the moves in the line shown. Don't claim a tactic or threat that isn't in it.
4. Treat small differences as a matter of taste. A move labelled Excellent or Good is fine to play.
5. For Black moves, explain how they counter the London's plans.
6. End with one move for the user to try or one question to think about.

## Change what it teaches

- `src/openings/london.json`: the four steps and Black's setups.
- `src/openings/positions.json`: the practice positions. Never write these by hand. Check candidates with `scripts/vet-positions.ts` and rebuild with `scripts/build-positions.ts`, then `scripts/cut-lines.ts` (see README.md).
- `src/coach/notes.ts`: the London ideas in words. Each note must be true in every position its condition allows.

Run `npm test` after any change.
