import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { createApiApp } from './api/app.js';
import { serializeRoom } from './lib/gameService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createGameServer() {
  const { app, store, service } = createApiApp({ realtime: 'socketio' });

  // Estáticos locales (en Vercel, public/** lo sirve el CDN directamente)
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/shared', express.static(path.join(__dirname, 'shared')));
  app.get('/vendor/phaser.min.js', (_req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', 'phaser', 'dist', 'phaser.min.js'));
  });
  app.get('/vendor/socket.io.min.js', (_req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js'));
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: '*' },
  });

  /** @type {Map<string, string>} */
  const socketToRoom = new Map();

  async function broadcastLobbyStats() {
    const counts = await store.getLobbyCounts();
    io.emit('lobby:update', {
      onlineCount: Math.max(io.engine.clientsCount, counts.onlineCount),
      queueCount: counts.queueCount,
      activeRooms: counts.activeRooms,
    });
  }

  async function leaveSocketRoom(socket, notifyOpponent = true) {
    const code = socketToRoom.get(socket.id);
    if (!code) return;

    socketToRoom.delete(socket.id);
    socket.leave(code);
    await service.leaveRoom({ roomCode: code, playerId: socket.id });

    if (notifyOpponent) {
      socket.to(code).emit('room:opponent_left', {
        message: 'Tu oponente abandonó la sala.',
      });
    }
    await broadcastLobbyStats();
  }

  io.on('connection', (socket) => {
    store.heartbeat(socket.id).then(() => broadcastLobbyStats());

    socket.on('lobby:stats', async (ack) => {
      const counts = await store.getLobbyCounts();
      const stats = {
        onlineCount: Math.max(io.engine.clientsCount, counts.onlineCount),
        queueCount: counts.queueCount,
        activeRooms: counts.activeRooms,
      };
      if (typeof ack === 'function') ack(stats);
    });

    socket.on('room:create', async ({ playerName } = {}, ack) => {
      await service.cancelMatch({ playerId: socket.id });
      await leaveSocketRoom(socket);

      const res = await service.createRoom({ playerId: socket.id, playerName });
      if (res.ok) {
        socketToRoom.set(socket.id, res.roomCode);
        socket.join(res.roomCode);
        await broadcastLobbyStats();
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('room:join', async ({ roomCode, playerName } = {}, ack) => {
      await service.cancelMatch({ playerId: socket.id });
      await leaveSocketRoom(socket);

      const res = await service.joinRoom({
        roomCode,
        playerId: socket.id,
        playerName,
      });

      if (res.ok) {
        socketToRoom.set(socket.id, res.roomCode);
        socket.join(res.roomCode);
        io.to(res.roomCode).emit('room:ready', { roomState: res.roomState });
        await broadcastLobbyStats();
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('matchmaking:find', async ({ playerName } = {}, ack) => {
      await leaveSocketRoom(socket);

      const res = await service.findMatch({ playerId: socket.id, playerName });
      if (res.ok && res.matched) {
        const room = await store.getRoom(res.roomCode);
        if (room) {
          const hostId = room.players[0].playerId;
          const hostSocket = io.sockets.sockets.get(hostId);

          socketToRoom.set(socket.id, res.roomCode);
          socket.join(res.roomCode);

          if (hostSocket && hostSocket.connected) {
            socketToRoom.set(hostId, res.roomCode);
            hostSocket.join(res.roomCode);
            hostSocket.emit('matchmaking:matched', {
              roomCode: res.roomCode,
              playerIndex: 0,
              roomState: serializeRoom(room),
            });
          }

          socket.emit('matchmaking:matched', {
            roomCode: res.roomCode,
            playerIndex: 1,
            roomState: serializeRoom(room),
          });
        }
      }

      await broadcastLobbyStats();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('matchmaking:cancel', async (_payload, ack) => {
      const cb = typeof _payload === 'function' ? _payload : ack;
      await service.cancelMatch({ playerId: socket.id });
      await broadcastLobbyStats();
      if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('game:preview', async ({ roomCode, rowIndex, stickIndices } = {}) => {
      const code = socketToRoom.get(socket.id);
      if (!code || (roomCode && roomCode !== code)) return;

      const res = await service.submitPreview({
        roomCode: code,
        playerId: socket.id,
        rowIndex,
        stickIndices,
      });
      if (res.ok) {
        socket.to(code).emit('game:opponent_preview', {
          rowIndex: res.roomState.preview.rowIndex,
          stickIndices: res.roomState.preview.stickIndices,
        });
      }
    });

    socket.on('game:move', async ({ roomCode, rowIndex, stickIndices } = {}, ack) => {
      const code = socketToRoom.get(socket.id);
      if (!code || (roomCode && roomCode !== code)) {
        if (typeof ack === 'function') ack({ ok: false, error: 'No perteneces a esta sala.' });
        return;
      }

      const res = await service.submitMove({
        roomCode: code,
        playerId: socket.id,
        rowIndex,
        stickIndices,
      });
      if (res.ok) {
        io.to(code).emit('game:state', { roomState: res.roomState });
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('game:rematch', async ({ roomCode } = {}, ack) => {
      const code = socketToRoom.get(socket.id);
      if (!code || (roomCode && roomCode !== code)) return;

      const res = await service.requestRematch({ roomCode: code, playerId: socket.id });
      if (res.ok) {
        if (res.restarted) {
          io.to(code).emit('game:restarted', { roomState: res.roomState });
        } else {
          io.to(code).emit('game:rematch_status', {
            rematchVotes: res.roomState.rematchVotes,
          });
        }
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:leave', async () => {
      await service.cancelMatch({ playerId: socket.id });
      await leaveSocketRoom(socket);
    });

    socket.on('disconnect', async () => {
      await service.cancelMatch({ playerId: socket.id });
      await leaveSocketRoom(socket);
      await broadcastLobbyStats();
    });
  });

  return { app, httpServer, io, store, service };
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
