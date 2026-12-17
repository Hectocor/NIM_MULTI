import express from 'express';
import { createStore } from '../lib/store.js';
import { createGameService } from '../lib/gameService.js';

export function createApiApp({ realtime = 'http-polling' } = {}) {
  const app = express();
  const store = createStore();
  const service = createGameService(store);

  app.use(express.json({ limit: '64kb' }));

  const healthHandler = async (req, res) => {
    const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : '';
    const stats = await service.getLobbyStats(playerId);
    res.json({
      ok: true,
      realtime,
      storage: stats.storage,
    });
  };

  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  app.get('/api/lobby/stats', async (req, res) => {
    const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : '';
    const stats = await service.getLobbyStats(playerId);
    res.json(stats);
  });

  app.post('/api/rooms', async (req, res) => {
    const { playerId, playerName } = req.body || {};
    const result = await service.createRoom({ playerId, playerName });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/rooms/join', async (req, res) => {
    const { roomCode, playerId, playerName } = req.body || {};
    const result = await service.joinRoom({ roomCode, playerId, playerName });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get('/api/rooms/:code', async (req, res) => {
    const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : '';
    const result = await service.getRoom({ roomCode: req.params.code, playerId });
    res.status(result.ok ? 200 : 404).json(result);
  });

  app.post('/api/rooms/:code/preview', async (req, res) => {
    const { playerId, rowIndex, stickIndices } = req.body || {};
    const result = await service.submitPreview({
      roomCode: req.params.code,
      playerId,
      rowIndex,
      stickIndices,
    });
    res.json(result);
  });

  app.post('/api/rooms/:code/move', async (req, res) => {
    const { playerId, rowIndex, stickIndices } = req.body || {};
    const result = await service.submitMove({
      roomCode: req.params.code,
      playerId,
      rowIndex,
      stickIndices,
    });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/rooms/:code/rematch', async (req, res) => {
    const { playerId } = req.body || {};
    const result = await service.requestRematch({
      roomCode: req.params.code,
      playerId,
    });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/rooms/:code/leave', async (req, res) => {
    const { playerId } = req.body || {};
    const result = await service.leaveRoom({
      roomCode: req.params.code,
      playerId,
    });
    res.json(result);
  });

  app.post('/api/matchmaking/find', async (req, res) => {
    const { playerId, playerName } = req.body || {};
    const result = await service.findMatch({ playerId, playerName });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get('/api/matchmaking/status', async (req, res) => {
    const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : '';
    const result = await service.pollMatchmaking({ playerId });
    res.json(result);
  });

  app.post('/api/matchmaking/cancel', async (req, res) => {
    const { playerId } = req.body || {};
    const result = await service.cancelMatch({ playerId });
    res.json(result);
  });

  app.use((err, _req, res, _next) => {
    console.error('API Error:', err);
    res.status(500).json({ ok: false, error: 'Error interno del servidor.' });
  });

  return { app, store, service };
}
