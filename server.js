import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { applyMove, createBoard } from './shared/nimLogic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sanitizeName(name, fallback = 'Jugador') {
  if (typeof name !== 'string') return fallback;
  const trimmed = name.trim().replace(/\s+/g, ' ').slice(0, 18);
  return trimmed.length > 0 ? trimmed : fallback;
}

function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
    if (!existingRooms.has(code)) return code;
  }
  return `N${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function serializeRoom(room) {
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
    rematchVotes: [...room.rematchVotes],
    players: room.players.map((p) => ({
      name: p.name,
      score: p.score,
      connected: p.connected,
    })),
  };
}

export function createGameServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: '*' },
  });

  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/shared', express.static(path.join(__dirname, 'shared')));
  app.get('/vendor/phaser.min.js', (_req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', 'phaser', 'dist', 'phaser.min.js'));
  });
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  /** @type {Map<string, any>} */
  const rooms = new Map();
  /** @type {Map<string, string>} */
  const socketToRoom = new Map();
  /** @type {Array<{ socketId: string, name: string }>} */
  let matchmakingQueue = [];

  function broadcastLobbyStats() {
    io.emit('lobby:update', {
      onlineCount: io.engine.clientsCount,
      queueCount: matchmakingQueue.length,
      activeRooms: rooms.size,
    });
  }

  function removeFromQueue(socketId) {
    const before = matchmakingQueue.length;
    matchmakingQueue = matchmakingQueue.filter((entry) => entry.socketId !== socketId);
    return matchmakingQueue.length !== before;
  }

  function leaveCurrentRoom(socket, notifyOpponent = true) {
    const code = socketToRoom.get(socket.id);
    if (!code) return;

    socketToRoom.delete(socket.id);
    socket.leave(code);

    const room = rooms.get(code);
    if (!room) return;

    const playerIdx = room.players.findIndex((p) => p.socketId === socket.id);
    if (playerIdx !== -1) {
      room.players[playerIdx].connected = false;
    }

    if (notifyOpponent) {
      socket.to(code).emit('room:opponent_left', {
        message: 'Tu oponente abandonó la sala.',
      });
    }

    rooms.delete(code);
    broadcastLobbyStats();
  }

  function createRoomInstance(hostSocket, hostName, guestSocket = null, guestName = null) {
    const code = generateRoomCode(rooms);
    const players = [
      {
        socketId: hostSocket.id,
        name: sanitizeName(hostName, 'Jugador 1'),
        score: 0,
        connected: true,
      },
    ];

    if (guestSocket) {
      players.push({
        socketId: guestSocket.id,
        name: sanitizeName(guestName, 'Jugador 2'),
        score: 0,
        connected: true,
      });
    }

    const room = {
      code,
      status: guestSocket ? 'playing' : 'waiting',
      board: createBoard(),
      startingPlayer: 0,
      turnIndex: 0,
      finished: false,
      winnerIndex: null,
      loserIndex: null,
      endReason: null,
      moveCount: 0,
      lastMove: null,
      rematchVotes: new Set(),
      players,
    };

    rooms.set(code, room);
    socketToRoom.set(hostSocket.id, code);
    hostSocket.join(code);

    if (guestSocket) {
      socketToRoom.set(guestSocket.id, code);
      guestSocket.join(code);
    }

    return room;
  }

  io.on('connection', (socket) => {
    broadcastLobbyStats();

    socket.on('lobby:stats', (ack) => {
      const stats = {
        onlineCount: io.engine.clientsCount,
        queueCount: matchmakingQueue.length,
        activeRooms: rooms.size,
      };
      if (typeof ack === 'function') ack(stats);
    });

    socket.on('room:create', ({ playerName } = {}, ack) => {
      removeFromQueue(socket.id);
      leaveCurrentRoom(socket);

      const room = createRoomInstance(socket, playerName);
      broadcastLobbyStats();

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode: room.code,
          playerIndex: 0,
          roomState: serializeRoom(room),
        });
      }
    });

    socket.on('room:join', ({ roomCode, playerName } = {}, ack) => {
      const normalizedCode = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
      const room = rooms.get(normalizedCode);

      if (!room) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'No existe una sala con ese código.' });
        }
        return;
      }

      if (room.players.length >= 2) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'La sala ya está llena.' });
        }
        return;
      }

      if (room.players[0].socketId === socket.id) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: 'Ya estás dentro de esta sala.' });
        }
        return;
      }

      removeFromQueue(socket.id);
      leaveCurrentRoom(socket);

      room.players.push({
        socketId: socket.id,
        name: sanitizeName(playerName, 'Jugador 2'),
        score: 0,
        connected: true,
      });
      room.status = 'playing';

      socketToRoom.set(socket.id, room.code);
      socket.join(room.code);

      const serialized = serializeRoom(room);
      io.to(room.code).emit('room:ready', { roomState: serialized });
      broadcastLobbyStats();

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode: room.code,
          playerIndex: 1,
          roomState: serialized,
        });
      }
    });

    socket.on('matchmaking:find', ({ playerName } = {}, ack) => {
      removeFromQueue(socket.id);
      leaveCurrentRoom(socket);

      const cleanName = sanitizeName(playerName, 'Jugador');
      const opponentEntry = matchmakingQueue.shift();

      if (opponentEntry) {
        const opponentSocket = io.sockets.sockets.get(opponentEntry.socketId);
        if (opponentSocket && opponentSocket.connected) {
          const room = createRoomInstance(opponentSocket, opponentEntry.name, socket, cleanName);
          const serialized = serializeRoom(room);

          opponentSocket.emit('matchmaking:matched', {
            roomCode: room.code,
            playerIndex: 0,
            roomState: serialized,
          });
          socket.emit('matchmaking:matched', {
            roomCode: room.code,
            playerIndex: 1,
            roomState: serialized,
          });
          broadcastLobbyStats();

          if (typeof ack === 'function') {
            ack({ ok: true, matched: true, roomCode: room.code, playerIndex: 1 });
          }
          return;
        }
      }

      matchmakingQueue.push({ socketId: socket.id, name: cleanName });
      broadcastLobbyStats();
      if (typeof ack === 'function') {
        ack({ ok: true, matched: false, queued: true });
      }
    });

    socket.on('matchmaking:cancel', (_payload, ack) => {
      const cb = typeof _payload === 'function' ? _payload : ack;
      removeFromQueue(socket.id);
      broadcastLobbyStats();
      if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('game:preview', ({ roomCode, rowIndex, stickIndices } = {}) => {
      const code = socketToRoom.get(socket.id);
      if (!code || (roomCode && roomCode !== code)) return;
      const room = rooms.get(code);
      if (!room || room.status !== 'playing' || room.finished) return;

      const playerIndex = room.players.findIndex((p) => p.socketId === socket.id);
      if (playerIndex !== room.turnIndex) return;

      socket.to(code).emit('game:opponent_preview', {
        rowIndex: Number.isInteger(rowIndex) ? rowIndex : -1,
        stickIndices: Array.isArray(stickIndices) ? stickIndices : [],
      });
    });

    socket.on('game:move', ({ roomCode, rowIndex, stickIndices } = {}, ack) => {
      const code = socketToRoom.get(socket.id);
      if (!code || (roomCode && roomCode !== code)) {
        if (typeof ack === 'function') ack({ ok: false, error: 'No perteneces a esta sala.' });
        return;
      }

      const room = rooms.get(code);
      if (!room || room.status !== 'playing') {
        if (typeof ack === 'function') ack({ ok: false, error: 'La partida no está activa.' });
        return;
      }

      if (room.finished) {
        if (typeof ack === 'function') ack({ ok: false, error: 'La partida ya terminó.' });
        return;
      }

      const playerIndex = room.players.findIndex((p) => p.socketId === socket.id);
      if (playerIndex !== room.turnIndex) {
        if (typeof ack === 'function') ack({ ok: false, error: 'No es tu turno.' });
        return;
      }

      const result = applyMove(room.board, playerIndex, rowIndex, stickIndices);
      if (!result.valid) {
        if (typeof ack === 'function') ack({ ok: false, error: result.error });
        return;
      }

      room.board = result.board;
      room.moveCount += 1;
      room.lastMove = {
        playerIndex,
        rowIndex,
        stickIndices: [...stickIndices],
      };

      if (result.finished) {
        room.finished = true;
        room.winnerIndex = result.winnerIndex;
        room.loserIndex = result.loserIndex;
        room.endReason = result.reason;
        room.players[result.winnerIndex].score += 1;
      } else {
        room.turnIndex = result.nextTurn;
      }

      const serialized = serializeRoom(room);
      io.to(code).emit('game:state', { roomState: serialized });

      if (typeof ack === 'function') {
        ack({ ok: true, roomState: serialized });
      }
    });

    socket.on('game:rematch', ({ roomCode } = {}, ack) => {
      const code = socketToRoom.get(socket.id);
      if (!code || (roomCode && roomCode !== code)) return;
      const room = rooms.get(code);
      if (!room || room.players.length < 2 || !room.finished) return;

      const playerIndex = room.players.findIndex((p) => p.socketId === socket.id);
      if (playerIndex === -1) return;

      room.rematchVotes.add(playerIndex);

      if (room.rematchVotes.size >= 2) {
        room.board = createBoard();
        room.startingPlayer = 1 - room.startingPlayer;
        room.turnIndex = room.startingPlayer;
        room.finished = false;
        room.winnerIndex = null;
        room.loserIndex = null;
        room.endReason = null;
        room.moveCount = 0;
        room.lastMove = null;
        room.rematchVotes.clear();

        const serialized = serializeRoom(room);
        io.to(code).emit('game:restarted', { roomState: serialized });
      } else {
        io.to(code).emit('game:rematch_status', {
          rematchVotes: [...room.rematchVotes],
        });
      }

      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:leave', () => {
      removeFromQueue(socket.id);
      leaveCurrentRoom(socket);
    });

    socket.on('disconnect', () => {
      removeFromQueue(socket.id);
      leaveCurrentRoom(socket);
      broadcastLobbyStats();
    });
  });

  return { app, httpServer, io, rooms };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const PORT = Number(process.env.PORT) || 3030;
  const { httpServer } = createGameServer();
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Nim de Fósforos escuchando en http://localhost:${PORT}`);
  });
}
