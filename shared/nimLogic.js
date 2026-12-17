export const INITIAL_COUNTS = [3, 5, 7];

/**
 * Crea un tablero inicial de Nim 3-5-7 donde cada posición representa un fósforo presente (true).
 * @returns {boolean[][]}
 */
export function createBoard() {
  return INITIAL_COUNTS.map((count) => Array(count).fill(true));
}

/**
 * Clona el estado del tablero.
 * @param {boolean[][]} board
 * @returns {boolean[][]}
 */
export function cloneBoard(board) {
  return board.map((row) => [...row]);
}

/**
 * Devuelve la cantidad de fósforos restantes por cada fila.
 * @param {boolean[][]} board
 * @returns {number[]}
 */
export function getRowCounts(board) {
  return board.map((row) => row.reduce((acc, present) => acc + (present ? 1 : 0), 0));
}

/**
 * Devuelve la cantidad total de fósforos restantes en el tablero.
 * @param {boolean[][]} board
 * @returns {number}
 */
export function getTotalRemaining(board) {
  return getRowCounts(board).reduce((a, b) => a + b, 0);
}

/**
 * Valida una jugada: al menos 1 fósforo de una única fila, todos disponibles.
 * @param {boolean[][]} board
 * @param {number} rowIndex
 * @param {number[]} stickIndices
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateMove(board, rowIndex, stickIndices) {
  if (!Array.isArray(board) || board.length !== 3) {
    return { valid: false, error: 'Tablero inválido.' };
  }
  if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= board.length) {
    return { valid: false, error: 'Fila inválida.' };
  }
  if (!Array.isArray(stickIndices) || stickIndices.length === 0) {
    return { valid: false, error: 'Debes seleccionar al menos un fósforo.' };
  }

  const row = board[rowIndex];
  const seen = new Set();

  for (const idx of stickIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= row.length) {
      return { valid: false, error: 'Índice de fósforo inválido.' };
    }
    if (seen.has(idx)) {
      return { valid: false, error: 'Fósforos duplicados en la jugada.' };
    }
    if (!row[idx]) {
      return { valid: false, error: 'Ese fósforo ya fue retirado.' };
    }
    seen.add(idx);
  }

  return { valid: true };
}

/**
 * Aplica una jugada válida y evalúa si la partida terminó según las reglas de Nim misère:
 * - Si queda 1 fósforo, el oponente queda con el último y pierde (gana quien jugó).
 * - Si quedan 0 fósforos, quien jugó tomó el último y pierde (gana el oponente).
 * @param {boolean[][]} board
 * @param {number} playerIndex - 0 o 1
 * @param {number} rowIndex
 * @param {number[]} stickIndices
 */
export function applyMove(board, playerIndex, rowIndex, stickIndices) {
  const check = validateMove(board, rowIndex, stickIndices);
  if (!check.valid) {
    return { valid: false, error: check.error };
  }

  const nextBoard = cloneBoard(board);
  for (const idx of stickIndices) {
    nextBoard[rowIndex][idx] = false;
  }

  const remaining = getTotalRemaining(nextBoard);
  if (remaining === 1) {
    return {
      valid: true,
      board: nextBoard,
      finished: true,
      winnerIndex: playerIndex,
      loserIndex: 1 - playerIndex,
      reason: 'left_one',
      removedCount: stickIndices.length,
    };
  }

  if (remaining === 0) {
    return {
      valid: true,
      board: nextBoard,
      finished: true,
      winnerIndex: 1 - playerIndex,
      loserIndex: playerIndex,
      reason: 'took_last',
      removedCount: stickIndices.length,
    };
  }

  return {
    valid: true,
    board: nextBoard,
    finished: false,
    nextTurn: 1 - playerIndex,
    removedCount: stickIndices.length,
  };
}

/**
 * Elige los primeros `count` fósforos disponibles de una fila.
 * @param {boolean[][]} board
 * @param {number} rowIndex
 * @param {number} count
 * @returns {number[]}
 */
function pickAvailableSticks(board, rowIndex, count) {
  const available = [];
  board[rowIndex].forEach((present, idx) => {
    if (present) available.push(idx);
  });
  return available.slice(0, count);
}

/**
 * Calcula una jugada de CPU para Nim misère.
 * @param {boolean[][]} board
 * @param {'expert' | 'casual'} difficulty
 * @returns {{ rowIndex: number, stickIndices: number[] }}
 */
export function chooseCpuMove(board, difficulty = 'expert') {
  const counts = getRowCounts(board);
  const nonEmptyRows = counts
    .map((count, rowIndex) => ({ rowIndex, count }))
    .filter((item) => item.count > 0);

  if (nonEmptyRows.length === 0) {
    return { rowIndex: 0, stickIndices: [] };
  }

  // En modo casual, a veces juega al azar (pero si puede ganar directo dejando 1, lo toma).
  if (difficulty === 'casual' && Math.random() < 0.55) {
    const choice = nonEmptyRows[Math.floor(Math.random() * nonEmptyRows.length)];
    const maxTake = choice.count > 1 && nonEmptyRows.length === 1 ? choice.count - 1 : choice.count;
    const take = Math.max(1, Math.floor(Math.random() * maxTake) + 1);
    return {
      rowIndex: choice.rowIndex,
      stickIndices: pickAvailableSticks(board, choice.rowIndex, take),
    };
  }

  // Estrategia óptima de Nim Misère
  const rowsGreaterThanOne = counts.filter((c) => c > 1).length;

  if (rowsGreaterThanOne <= 1) {
    const onesCount = counts.filter((c) => c === 1).length;
    if (rowsGreaterThanOne === 1) {
      const bigRow = counts.findIndex((c) => c > 1);
      // Queremos dejar un número impar de filas de tamaño 1.
      const target = onesCount % 2 === 0 ? 1 : 0;
      const take = counts[bigRow] - target;
      return {
        rowIndex: bigRow,
        stickIndices: pickAvailableSticks(board, bigRow, take),
      };
    }

    // Todas las filas restantes tienen 1 fósforo.
    const oneRow = counts.findIndex((c) => c === 1);
    return {
      rowIndex: oneRow,
      stickIndices: pickAvailableSticks(board, oneRow, 1),
    };
  }

  const nimSum = counts.reduce((acc, c) => acc ^ c, 0);
  if (nimSum !== 0) {
    for (let r = 0; r < counts.length; r++) {
      const target = counts[r] ^ nimSum;
      if (target < counts[r]) {
        const take = counts[r] - target;
        return {
          rowIndex: r,
          stickIndices: pickAvailableSticks(board, r, take),
        };
      }
    }
  }

  // Posición perdedora ante juego perfecto: retirar 1 de la fila más grande para prolongar.
  const largest = nonEmptyRows.reduce((best, cur) => (cur.count > best.count ? cur : best));
  return {
    rowIndex: largest.rowIndex,
    stickIndices: pickAvailableSticks(board, largest.rowIndex, 1),
  };
}
