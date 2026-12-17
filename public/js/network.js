class NetworkClient {
  constructor() {
    this.socket = window.io();
  }

  emitAck(event, payload = {}) {
    return new Promise((resolve) => {
      this.socket.emit(event, payload, (response) => {
        resolve(response || { ok: false, error: 'Sin respuesta del servidor.' });
      });
    });
  }

  getStats() {
    return new Promise((resolve) => {
      this.socket.emit('lobby:stats', (stats) => resolve(stats));
    });
  }

  createRoom(playerName) {
    return this.emitAck('room:create', { playerName });
  }

  joinRoom(roomCode, playerName) {
    return this.emitAck('room:join', { roomCode, playerName });
  }

  findMatch(playerName) {
    return this.emitAck('matchmaking:find', { playerName });
  }

  cancelMatch() {
    return this.emitAck('matchmaking:cancel');
  }

  sendPreview(roomCode, rowIndex, stickIndices) {
    this.socket.emit('game:preview', { roomCode, rowIndex, stickIndices });
  }

  sendMove(roomCode, rowIndex, stickIndices) {
    return this.emitAck('game:move', { roomCode, rowIndex, stickIndices });
  }

  requestRematch(roomCode) {
    return this.emitAck('game:rematch', { roomCode });
  }

  leaveRoom() {
    this.socket.emit('room:leave');
  }

  on(event, handler) {
    this.socket.on(event, handler);
    return () => this.socket.off(event, handler);
  }
}

export const network = new NetworkClient();
