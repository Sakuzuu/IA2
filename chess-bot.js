(function () {
  "use strict";

  const pieceValue = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 0 };
  const mateScore = 100000;
  const timedOut = Symbol("search timeout");

  function evaluate(chess) {
    let score = 0;
    chess.board().forEach((row, rank) => row.forEach((piece, file) => {
      if (!piece) return;
      const center = 7 - Math.abs(file - 3.5) - Math.abs(rank - 3.5);
      const advance = piece.color === "w" ? 6 - rank : rank - 1;
      let position = 0;
      if (piece.type === "p") position = advance * 9 + center * 5;
      if (piece.type === "n" || piece.type === "b") position = center * 12;
      if (piece.type === "k") position = -center * 7 + (piece.color === "w" ? rank : 7 - rank) * 4;
      score += (piece.color === chess.turn() ? 1 : -1) * (pieceValue[piece.type] + position);
    }));
    return score;
  }

  function priority(move) {
    return (move.san.endsWith("#") ? mateScore : move.san.endsWith("+") ? 50 : 0) +
      (move.captured ? 10 * pieceValue[move.captured] - pieceValue[move.piece] : 0) +
      (pieceValue[move.promotion] || 0);
  }

  function draw(chess) {
    return chess.isDrawByFiftyMoves() || chess.isInsufficientMaterial() || chess.isThreefoldRepetition();
  }

  function search(chess, depth, alpha, beta, ply, checkTime) {
    checkTime();
    if (depth === 0) {
      if (chess.isCheckmate()) return ply - mateScore;
      return draw(chess) || chess.isStalemate() ? 0 : evaluate(chess);
    }
    const moves = chess.moves({ verbose: true });
    if (!moves.length) return chess.isCheck() ? ply - mateScore : 0;
    if (draw(chess)) return 0;
    moves.sort((left, right) => priority(right) - priority(left));
    let best = -Infinity;
    for (const move of moves) {
      chess.move(move);
      try {
        best = Math.max(best, -search(chess, depth - 1, -beta, -alpha, ply + 1, checkTime));
      } finally {
        chess.undo();
      }
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    return best;
  }

  function chooseMove(chess, difficulty, random = Math.random) {
    const moves = chess.moves({ verbose: true });
    if (!moves.length || draw(chess)) return null;
    if (difficulty === "low") {
      const weights = moves.map(move => move.captured || move.promotion ? 3 : 1);
      let ticket = random() * weights.reduce((sum, weight) => sum + weight, 0);
      return moves.find((_, index) => (ticket -= weights[index]) < 0);
    }
    const mate = moves.find(move => move.san.endsWith("#"));
    if (mate) return mate;

    const hard = difficulty === "hard";
    const deadline = Date.now() + (hard ? 1100 : 450);
    const checkTime = () => {
      if (Date.now() >= deadline) throw timedOut;
    };
    moves.sort((left, right) => priority(right) - priority(left));
    let best = moves[0];
    for (let depth = 1; depth <= (hard ? 4 : 2); depth++) {
      try {
        let bestScore = -Infinity;
        let candidate = best;
        for (const move of moves) {
          chess.move(move);
          let score;
          try {
            score = -search(chess, depth - 1, -Infinity, -bestScore, 1, checkTime);
          } finally {
            chess.undo();
          }
          if (score > bestScore) {
            bestScore = score;
            candidate = move;
          }
        }
        best = candidate;
        moves.unshift(...moves.splice(moves.indexOf(best), 1));
        if (bestScore >= mateScore - depth) break;
      } catch (error) {
        if (error !== timedOut) throw error;
        break;
      }
    }
    return best;
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { chooseMove };
  } else {
    importScripts("vendor/chess.js?v=1.4.0");
    self.onmessage = ({ data }) => {
      try {
        const chess = new self.Chess();
        data.history.forEach(move => chess.move(move));
        const move = chooseMove(chess, data.difficulty);
        self.postMessage(move ? { from: move.from, to: move.to, promotion: move.promotion } : null);
      } catch (_) {
        self.postMessage(null);
      }
    };
  }
})();
