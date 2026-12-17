import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as createClient } from 'socket.io-client';
import {
  applyMove,
  chooseCpuMove,
  createBoard,
  getRowCounts,
  getTotalRemaining,
  validateMove,
} from '../shared/nimLogic.js';
import { createGameServer } from '../server.js';
import { createApiApp } from '../api/app.js';

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, resolve);
  });
}

function waitForEvent(socket, event) {
  return new Promise((resolve) => {
    socket.once(event, resolve);
  });
}

test('tablero inicial es 3-5-7 con 15 fósforos', () => {
  const board = createBoard();
  assert.deepEqual(getRowCounts(board), [3, 5, 7]);
  assert.equal(getTotalRemaining(board), 15);
});

test('validateMove rechaza jugadas inválidas', () => {
  const board = createBoard();
  assert.equal(validateMove(board, 0, []).valid, false);
  assert.equal(validateMove(board, 3, [0]).valid, false);
  assert.equal(validateMove(board, 0, [0, 0]).valid, false);
  assert.equal(validateMove(board, 0, [3]).valid, false);
  assert.equal(validateMove(board, 0, [0, 2]).valid, true);
});

test('applyMove declara victoria al dejar 1 fósforo (misère)', () => {
  const board = [
    [false, false, false],
    [false, false, false, false, false],
    [true, true, true, true, false, false, false],
  ];
  const res = applyMove(board, 0, 2, [0, 1, 2]);
  assert.equal(res.valid, true);
  assert.equal(res.finished, true);
  assert.equal(res.winnerIndex, 0);
  assert.equal(res.loserIndex, 1);
  assert.equal(res.reason, 'left_one');
});

test('applyMove declara derrota al retirar todos los fósforos restantes', () => {
  const board = [
    [true, true, false],
    [false, false, false, false, false],
    [false, false, false, false, false, false, false],
  ];
  const res = applyMove(board, 1, 0, [0, 1]);
  assert.equal(res.valid, true);
  assert.equal(res.finished, true);
  assert.equal(res.winnerIndex, 0);
  assert.equal(res.loserIndex, 1);
  assert.equal(res.reason, 'took_last');
});

test('CPU experto juega óptimo en posiciones críticas de Nim misère', () => {
  // [0, 0, 4] -> debe dejar 1 en fila 2 (retirar 3)
  const b1 = [
    [false, false, false],
    [false, false, false, false, false],
    [true, true, true, true, false, false, false],
  ];
  const m1 = chooseCpuMove(b1, 'expert');
  assert.equal(m1.rowIndex, 2);
  assert.equal(m1.stickIndices.length, 3);

  // [1, 1, 2] -> debe dejar número impar de 1s ([1, 1, 1], retirar 1 de fila 2)
  const b2 = [
    [true, false, false],
    [true, false, false, false, false],
    [true, true, false, false, false, false, false],
  ];
  const m2 = chooseCpuMove(b2, 'expert');
  assert.equal(m2.rowIndex, 2);
  assert.equal(m2.stickIndices.length, 1);

  // [0, 1, 3] -> debe retirar los 3 de fila 2 para dejar [0, 1, 0] y ganar directo
  const b3 = [
    [false, false, false],
    [true, false, false, false, false],
    [true, true, true, false, false, false, false],
  ];
  const m3 = chooseCpuMove(b3, 'expert');
  assert.equal(m3.rowIndex, 2);
  assert.equal(m3.stickIndices.length, 3);
});

test('servidor multijugador: sala privada, turnos, victoria y revancha', async (t) => {
  const { httpServer, io } = createGameServer();
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const c1 = createClient(baseUrl, { transports: ['websocket'] });
  const c2 = createClient(baseUrl, { transports: ['websocket'] });

  t.after(async () => {
    c1.disconnect();
    c2.disconnect();
    await new Promise((resolve) => io.close(resolve));
  });

  await Promise.all([waitForEvent(c1, 'connect'), waitForEvent(c2, 'connect')]);

  // Verificar endpoints estáticos y /health
  const healthRes = await fetch(`${baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  const phaserRes = await fetch(`${baseUrl}/vendor/phaser.min.js`);
  assert.equal(phaserRes.status, 200);

  // Crear sala y unirse
  const createRes = await emitAck(c1, 'room:create', { playerName: 'Ana' });
  assert.equal(createRes.ok, true);
  assert.equal(createRes.playerIndex, 0);

  const readyPromise = waitForEvent(c1, 'room:ready');
  const joinRes = await emitAck(c2, 'room:join', {
    roomCode: createRes.roomCode,
    playerName: 'Luis',
  });
  assert.equal(joinRes.ok, true);
  assert.equal(joinRes.playerIndex, 1);
  await readyPromise;

  // Jugador 2 intenta jugar fuera de turno -> rechazado
  const outOfTurn = await emitAck(c2, 'game:move', {
    roomCode: createRes.roomCode,
    rowIndex: 0,
    stickIndices: [0],
  });
  assert.equal(outOfTurn.ok, false);

  // Secuencia de jugadas hasta dejar 1 fósforo:
  // J1 quita toda fila 0 (3) -> quedan [0, 5, 7]
  let stateP = waitForEvent(c2, 'game:state');
  let m = await emitAck(c1, 'game:move', {
    roomCode: createRes.roomCode,
    rowIndex: 0,
    stickIndices: [0, 1, 2],
  });
  assert.equal(m.ok, true);
  await stateP;

  // J2 quita toda fila 1 (5) -> quedan [0, 0, 7]
  stateP = waitForEvent(c1, 'game:state');
  m = await emitAck(c2, 'game:move', {
    roomCode: createRes.roomCode,
    rowIndex: 1,
    stickIndices: [0, 1, 2, 3, 4],
  });
  assert.equal(m.ok, true);
  await stateP;

  // J1 quita 6 de fila 2 -> queda 1 fósforo -> J1 gana
  stateP = waitForEvent(c2, 'game:state');
  m = await emitAck(c1, 'game:move', {
    roomCode: createRes.roomCode,
    rowIndex: 2,
    stickIndices: [0, 1, 2, 3, 4, 5],
  });
  assert.equal(m.ok, true);
  assert.equal(m.roomState.finished, true);
  assert.equal(m.roomState.winnerIndex, 0);
  assert.equal(m.roomState.players[0].score, 1);
  await stateP;

  // Revancha: ambos votan y la partida reinicia alternando quien empieza
  const restartedP = waitForEvent(c1, 'game:restarted');
  await emitAck(c1, 'game:rematch', { roomCode: createRes.roomCode });
  await emitAck(c2, 'game:rematch', { roomCode: createRes.roomCode });
  const restarted = await restartedP;

  assert.equal(restarted.roomState.finished, false);
  assert.equal(restarted.roomState.turnIndex, 1);
  assert.deepEqual(getRowCounts(restarted.roomState.board), [3, 5, 7]);
});

test('API HTTP serverless (Vercel): salas, matchmaking, jugadas, revancha y abandono', async (t) => {
  const { app } = createApiApp({ realtime: 'http-polling' });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const post = async (url, body) => {
    const res = await fetch(`${baseUrl}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json();
  };

  const health = await (await fetch(`${baseUrl}/api/health?playerId=p1`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.realtime, 'http-polling');
  assert.equal(health.storage, 'memory');

  // Matchmaking HTTP
  const mm1 = await post('/api/matchmaking/find', { playerId: 'p1', playerName: 'Ana' });
  assert.equal(mm1.ok, true);
  assert.equal(mm1.queued, true);

  const mm2 = await post('/api/matchmaking/find', { playerId: 'p2', playerName: 'Luis' });
  assert.equal(mm2.ok, true);
  assert.equal(mm2.matched, true);
  assert.equal(mm2.playerIndex, 1);

  const mm1Poll = await (await fetch(`${baseUrl}/api/matchmaking/status?playerId=p1`)).json();
  assert.equal(mm1Poll.matched, true);
  assert.equal(mm1Poll.roomCode, mm2.roomCode);
  assert.equal(mm1Poll.playerIndex, 0);

  const code = mm2.roomCode;

  // Jugada fuera de turno rechazada
  const badMove = await post(`/api/rooms/${code}/move`, {
    playerId: 'p2',
    rowIndex: 0,
    stickIndices: [0],
  });
  assert.equal(badMove.ok, false);

  // J1 quita 3 de fila 0, J2 quita 5 de fila 1, J1 quita 6 de fila 2 -> J1 gana
  const m1 = await post(`/api/rooms/${code}/move`, {
    playerId: 'p1',
    rowIndex: 0,
    stickIndices: [0, 1, 2],
  });
  assert.equal(m1.ok, true);

  const m2 = await post(`/api/rooms/${code}/move`, {
    playerId: 'p2',
    rowIndex: 1,
    stickIndices: [0, 1, 2, 3, 4],
  });
  assert.equal(m2.ok, true);

  const m3 = await post(`/api/rooms/${code}/move`, {
    playerId: 'p1',
    rowIndex: 2,
    stickIndices: [0, 1, 2, 3, 4, 5],
  });
  assert.equal(m3.ok, true);
  assert.equal(m3.roomState.finished, true);
  assert.equal(m3.roomState.winnerIndex, 0);

  // Revancha por HTTP
  const r1 = await post(`/api/rooms/${code}/rematch`, { playerId: 'p1' });
  assert.equal(r1.restarted, false);
  const r2 = await post(`/api/rooms/${code}/rematch`, { playerId: 'p2' });
  assert.equal(r2.restarted, true);
  assert.equal(r2.roomState.turnIndex, 1);

  // Abandono notifica al rival en la sala
  await post(`/api/rooms/${code}/leave`, { playerId: 'p1' });
  const roomPoll = await (await fetch(`${baseUrl}/api/rooms/${code}?playerId=p2`)).json();
  assert.equal(roomPoll.roomState.status, 'abandoned');
});
