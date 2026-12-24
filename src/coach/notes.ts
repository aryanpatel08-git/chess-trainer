import type { Chess, Move, Square } from 'chess.js';

/**
 * London ideas in words. A note is used only when its move is sound according to
 * Stockfish and `when` is true of the position BEFORE the move, so keep each
 * text true for every position its condition allows.
 */
interface Note {
  color: 'w' | 'b';
  san: RegExp;
  when?: (board: (square: Square) => string, chess: Chess, move: Move) => boolean;
  text: string;
}

const NOTES: Note[] = [
  // White
  { color: 'w', san: /^c3$/, when: (at) => at('d4') === 'wp' && at('c5') === 'bp', text: "backs up d4, so if Black takes there you can recapture with a pawn and keep your centre" },
  { color: 'w', san: /^c3$/, when: (at) => at('d4') === 'wp', text: 'completes the London pawn triangle of c3, d4 and e3, which is hard to break down' },
  { color: 'w', san: /^Bg3$/, when: (at) => at('d6') === 'bb' && at('f4') === 'wb' && at('h1') === 'wr' && at('h2') === 'wp', text: 'invites a trade on your terms: if Black takes on g3, hxg3 opens the h-file for your rook' },
  { color: 'w', san: /^Bxd6$/, when: (at, c) => at('d6') === 'bb' && at('c5') !== 'wp' && c.attackers('d6', 'b').length > 0, text: 'trades the dark-squared bishops. It keeps things simple, but gives up the piece the London is built around' },
  { color: 'w', san: /^Ne5$/, when: (at) => at('d4') === 'wp', text: "reaches the London's dream square: d4 supports the knight, and it eyes Black's kingside" },
  { color: 'w', san: /^Nb?d2$/, when: (_at, _c, m) => m.from === 'b1', text: 'supports a later e4 and leaves the c-pawn free to go to c3' },
  { color: 'w', san: /^Nc3$/, text: 'develops quickly and watches e4 and d5, but blocks the c-pawn, so c3 can no longer support d4' },
  { color: 'w', san: /^Bd3$/, text: "puts the bishop on its best attacking diagonal, aimed at h7 on Black's kingside" },
  { color: 'w', san: /^Be2$/, when: (_at, _c, m) => m.from === 'f1', text: 'is a modest, safe developing move that clears the way to castle' },
  { color: 'w', san: /^h3$/, when: (at) => at('f4') === 'wb', text: 'gives the London bishop a retreat on h2, so ...Nh5 can no longer trap it into a trade' },
  { color: 'w', san: /^dxc5$/, when: (at) => at('c5') === 'bp', text: "takes a pawn but loosens your grip on the centre, so watch for Black winning it back" },
  { color: 'w', san: /^c4$/, when: (at) => at('d4') === 'wp', text: "fights for d5 in Queen's Gambit style. It's more ambitious than c3, but a pawn on c3 can no longer back up d4" },
  { color: 'w', san: /^e4$/, when: (at) => at('e3') === 'wp', text: 'is the central break the London often builds toward, opening lines for your pieces' },
  { color: 'w', san: /^Qb3$/, when: (at) => at('b6') === 'bq', text: 'covers b2 and offers a queen trade, which takes the sting out of ...Qb6' },
  // Black
  { color: 'b', san: /^c5$/, when: (at) => at('d4') === 'wp', text: "is the main counter to the London: it hits d4 and can clear the way for ...Qb6" },
  { color: 'b', san: /^Qb6$/, when: (at) => at('b2') === 'wp' && at('c1') !== 'wb', text: 'targets b2, the pawn the London bishop stopped guarding when it left c1' },
  { color: 'b', san: /^Bd6$/, when: (at) => at('f4') === 'wb', text: "challenges the London bishop directly and offers to trade White's key piece" },
  { color: 'b', san: /^Nh5$/, when: (at) => at('f4') === 'wb', text: 'chases the London bishop and hopes to win the bishop pair' },
  { color: 'b', san: /^Bf5$/, text: 'gets the light-squared bishop outside the pawn chain, copying the London idea' },
  { color: 'b', san: /^Bg4$/, when: (at) => at('f3') === 'wn', text: 'puts pressure on the f3 knight, one of the defenders of d4' },
  { color: 'b', san: /^Nc6$/, when: (at) => at('d4') === 'wp', text: 'develops and adds pressure to d4' },
  { color: 'b', san: /^cxd4$/, text: 'releases the tension in the centre and gives Black the half-open c-file to work with' },
  { color: 'b', san: /^Be7$/, text: 'is a solid developing move that gets ready to castle without offering a bishop trade' },
  { color: 'b', san: /^b6$/, when: (at) => at('c8') === 'bb', text: 'makes room for the light-squared bishop on b7 or a6, solving the problem piece of ...e6 setups' },
  { color: 'b', san: /^Ne4$/, text: 'plants a knight in the centre' },
  { color: 'b', san: /^g6$/, when: (at) => at('f8') === 'bb', text: "prepares ...Bg7, where the bishop would aim down the long diagonal at the centre" },
  { color: 'b', san: /^Bg7$/, text: 'puts the bishop on the long diagonal and gets ready to castle' },
  { color: 'b', san: /^d6$/, text: 'takes control of e5, the square White wants for a knight' },
  { color: 'b', san: /^e6$/, when: (at) => at('c8') === 'bb', text: 'is solid and opens the f8 bishop, though it shuts in the bishop on c8' },
  // Either side
  { color: 'w', san: /^O-O(-O)?$/, text: 'tucks the king away and brings a rook into the game' },
  { color: 'b', san: /^O-O(-O)?$/, text: 'tucks the king away and brings a rook into the game' }
];

export function findNote(chess: Chess, move: Move): string | null {
  const at = (square: Square) => {
    const piece = chess.get(square);
    return piece ? piece.color + piece.type : '';
  };
  const san = move.san.replace(/[+#]$/, '');
  const note = NOTES.find((n) => n.color === move.color && n.san.test(san) && (n.when?.(at, chess, move) ?? true));
  return note?.text ?? null;
}
