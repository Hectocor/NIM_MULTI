import { applyMove, createBoard } from '../shared/nimLogic.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sanitizeName(name, fallback = 'Jugador') {
  if (typeof name !== 'string') return fallback;
  const trimmed = name.trim().replace(/\s+/g, ' ').slice(0, 18);
  return trimmed.length > 0 ? trimmed : fallback;
}

function sanitizeId(id) {
  if (typeof id !== 'string') return '';
  return id.trim().slice(0, 64);
}

export function serializeRoom(room) {
  return {
    code: room.code,
    status: room.status,
    board: room.board,
    turnIndex: room.turnIndex,
    startingPlayer: room.startingPlayer,
    finished: room.finished,
    winnerIndex: room.winnerIndex,
    loserIndex: room.loserIndex,
    endReason: room.endReason,
    moveCount: room.moveCount,
    lastMove: room.lastMove,
    rematchVotes: [...(room.rematchVotes || [])],
    preview: room.preview || { playerIndex: -1, rowIndex: -1, stickIndices: [] },
    version: room.version || 1,
    players: room.players.map((p) => ({
      name: p.name,
      score: p.score,
      connected: p.connected,
    })),
  };
}

export function createGameService(store) {
  async function generateRoomCode() {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 5; i++) {
        code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
      }
      const existing = await store.getRoom(code);
      if (!existing) return code;
    }
    return `N${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  async function buildRoom(hostId, hostName, guestId = null, guestName = null) {
    const code = await generateRoomCode();
    const players = [
      {
        playerId: hostId,
        name: sanitizeName(hostName, 'Jugador 1'),
        score: 0,
        connected: true,
      },
    ];

    if (guestId) {
      players.push({
        playerId: guestId,
        name: sanitizeName(guestName, 'Jugador 2'),
        score: 0,
        connected: true,
      });
    }

    const room = {
      code,
      status: guestId ? 'playing' : 'waiting',
      board: createBoard(),
      startingPlayer: 0,
      turnIndex: 0,
      finished: false,
      winnerIndex: null,
      loserIndex: null,
      endReason: null,
      moveCount: 0,
      lastMove: null,
      rematchVotes: [],
      preview: { playerIndex: -1, rowIndex: -1, stickIndices: [] },
      version: 1,
      players,
    };

    await store.setRoom(code, room);
    return room;
  }

  async function removeFromQueue(playerId) {
    const queue = await store.getQueue();
    const filtered = queue.filter((item) => item.playerId !== playerId);
    if (filtered.length !== queue.length) {
      await store.setQueue(filtered);
    }
  }

  return {
    async getLobbyStats(playerId) {
      if (playerId) await store.heartbeat(sanitizeId(playerId));
      return store.getLobbyCounts();
    },

    async createRoom({ playerId, playerName }) {
      const pid = sanitizeId(playerId);
      if (!pid) return { ok: false, error: 'Identificador de jugador inválido.' };

      await store.heartbeat(pid);
      await removeFromQueue(pid);
      await store.deleteMatch(pid);

      const room = await buildRoom(pid, playerName);
      return {
        ok: true,
        roomCode: room.code,
        playerIndex: 0,
        roomState: serializeRoom(room),
      };
    },

    async joinRoom({ roomCode, playerId, playerName }) {
      const pid = sanitizeId(playerId);
      if (!pid) return { ok: false, error: 'Identificador de jugador inválido.' };

      const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
      const room = await store.getRoom(code);

      if (!room || room.status === 'abandoned') {
        return { ok: false, error: 'No existe una sala con ese código.' };
      }
      if (room.players.length >= 2) {
        return { ok: false, error: 'La sala ya está llena.' };
      }
      if (room.players[0].playerId === pid) {
        return { ok: false, error: 'Ya estás dentro de esta sala.' };
      }

      await store.heartbeat(pid);
      await removeFromQueue(pid);
      await store.deleteMatch(pid);

      room.players.push({
        playerId: pid,
        name: sanitizeName(playerName, 'Jugador 2'),
        score: 0,
        connected: true,
      });
      room.status = 'playing';
      room.version += 1;

      await store.setRoom(code, room);

      return {
        ok: true,
        roomCode: room.code,
        playerIndex: 1,
        roomState: serializeRoom(room),
      };
    },

    async getRoom({ roomCode, playerId }) {
      const pid = sanitizeId(playerId);
      if (pid) await store.heartbeat(pid);

      const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
      const room = await store.getRoom(code);
      if (!room) {
        return { ok: false, error: 'La sala no existe o expiró.' };
      }

      const playerIndex = pid ? room.players.findIndex((p) => p.playerId === pid) : -1;
      return {
        ok: true,
        playerIndex,
        roomState: serializeRoom(room),
      };
    },

    async findMatch({ playerId, playerName }) {
      const pid = sanitizeId(playerId);
      if (!pid) return { ok: false, error: 'Identificador de jugador inválido.' };

      await store.heartbeat(pid);

      const existingMatch = await store.getMatch(pid);
      if (existingMatch) {
        const room = await store.getRoom(existingMatch.roomCode);
        if (room && room.status !== 'abandoned') {
          await store.deleteMatch(pid);
          return {
            ok: true,
            matched: true,
            roomCode: room.code,
            playerIndex: existingMatch.playerIndex,
            roomState: serializeRoom(room),
          };
        }
        await store.deleteMatch(pid);
      }

      const cleanName = sanitizeName(playerName, 'Jugador');
      const queue = await store.getQueue();

      // Buscar un oponente distinto en la cola
      const opponentIdx = queue.findIndex((entry) => entry.playerId !== pid);
      if (opponentIdx !== -1) {
        const [opponent] = queue.splice(opponentIdx, 1);
        await store.setQueue(queue);

        const room = await buildRoom(opponent.playerId, opponent.name, pid, cleanName);
        await store.setMatch(opponent.playerId, {
          roomCode: room.code,
          playerIndex: 0,
        });

        return {
          ok: true,
          matched: true,
          roomCode: room.code,
          playerIndex: 1,
          roomState: serializeRoom(room),
        };
      }

      // Actualizar o agregar a la cola
      const alreadyQueued = queue.find((entry) => entry.playerId === pid);
      if (alreadyQueued) {
        alreadyQueued.ts = Date.now();
        alreadyQueued.name = cleanName;
      } else {
        queue.push({ playerId: pid, name: cleanName, ts: Date.now() });
      }
      await store.setQueue(queue);

      return { ok: true, matched: false, queued: true };
    },

    async pollMatchmaking({ playerId }) {
      const pid = sanitizeId(playerId);
      if (!pid) return { ok: false, error: 'Identificador de jugador inválido.' };

      await store.heartbeat(pid);
      const match = await store.getMatch(pid);
      if (!match) {
        return { ok: true, matched: false };
      }

      const room = await store.getRoom(match.roomCode);
      if (!room || room.status === 'abandoned') {
        await store.deleteMatch(pid);
        return { ok: true, matched: false };
      }

      await store.deleteMatch(pid);
      return {
        ok: true,
        matched: true,
        roomCode: room.code,
        playerIndex: match.playerIndex,
        roomState: serializeRoom(room),
      };
    },

    async cancelMatch({ playerId }) {
      const pid = sanitizeId(playerId);
      if (!pid) return { ok: true };
      await removeFromQueue(pid);
      await store.deleteMatch(pid);
      return { ok: true };
    },

    async submitPreview({ roomCode, playerId, rowIndex, stickIndices }) {
      const pid = sanitizeId(playerId);
      const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
      const room = await store.getRoom(code);
      if (!room || room.status !== 'playing' || room.finished) {
        return { ok: false };
      }

      const playerIndex = room.players.findIndex((p) => p.playerId === pid);
      if (playerIndex !== room.turnIndex) {
        return { ok: false };
      }

      room.preview = {
        playerIndex,
        rowIndex: Number.isInteger(rowIndex) ? rowIndex : -1,
        stickIndices: Array.isArray(stickIndices) ? stickIndices.slice(0, 7) : [],
      };
      room.version += 1;
      await store.setRoom(code, room);

      return { ok: true, roomState: serializeRoom(room) };
    },

    async submitMove({ roomCode, playerId, rowIndex, stickIndices }) {
      const pid = sanitizeId(playerId);
      const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
      const room = await store.getRoom(code);

      if (!room || room.status !== 'playing') {
        return { ok: false, error: 'La partida no está activa.' };
      }
      if (room.finished) {
        return { ok: false, error: 'La partida ya terminó.' };
      }

      const playerIndex = room.players.findIndex((p) => p.playerId === pid);
      if (playerIndex === -1) {
        return { ok: false, error: 'No perteneces a esta sala.' };
      }
      if (playerIndex !== room.turnIndex) {
        return { ok: false, error: 'No es tu turno.' };
      }

      const result = applyMove(room.board, playerIndex, rowIndex, stickIndices);
      if (!result.valid) {
        return { ok: false, error: result.error };
      }

      room.board = result.board;
      room.moveCount += 1;
      room.lastMove = {
        playerIndex,
        rowIndex,
        stickIndices: [...stickIndices],
      };
      room.preview = { playerIndex: -1, rowIndex: -1, stickIndices: [] };
      room.version += 1;

      if (result.finished) {
        room.finished = true;
        room.winnerIndex = result.winnerIndex;
        room.loserIndex = result.loserIndex;
        room.endReason = result.reason;
        room.players[result.winnerIndex].score += 1;
      } else {
        room.turnIndex = result.nextTurn;
      }

      await store.setRoom(code, room);
      return { ok: true, roomState: serializeRoom(room) };
    },

    async requestRematch({ roomCode, playerId }) {
      const pid = sanitizeId(playerId);
      const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
      const room = await store.getRoom(code);

      if (!room || room.players.length < 2 || !room.finished) {
        return { ok: false, error: 'No se puede solicitar revancha ahora.' };
      }

      const playerIndex = room.players.findIndex((p) => p.playerId === pid);
      if (playerIndex === -1) {
        return { ok: false, error: 'No perteneces a esta sala.' };
      }

      const votes = new Set(room.rematchVotes || []);
      votes.add(playerIndex);
      room.rematchVotes = [...votes];
      room.version += 1;

      let restarted = false;
      if (votes.size >= 2) {
        room.board = createBoard();
        room.startingPlayer = 1 - room.startingPlayer;
        room.turnIndex = room.startingPlayer;
        room.finished = false;
        room.winnerIndex = null;
        room.loserIndex = null;
        room.endReason = null;
        room.moveCount = 0;
        room.lastMove = null;
        room.rematchVotes = [];
        room.preview = { playerIndex: -1, rowIndex: -1, stickIndices: [] };
        restarted = true;
      }

      await store.setRoom(code, room);
      return {
        ok: true,
        restarted,
        roomState: serializeRoom(room),
      };
    },

    async leaveRoom({ roomCode, playerId }) {
      const pid = sanitizeId(playerId);
      const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
      if (!code) return { ok: true };

      const room = await store.getRoom(code);
      if (!room) return { ok: true };

      const playerIndex = room.players.findIndex((p) => p.playerId === pid);
      if (playerIndex !== -1) {
        room.players[playerIndex].connected = false;
      }

      if (room.players.length < 2) {
        await store.deleteRoom(code);
      } else {
        room.status = 'abandoned';
        room.version += 1;
        await store.setRoom(code, room, 60);
      }

      return { ok: true };
    },
  };
}
