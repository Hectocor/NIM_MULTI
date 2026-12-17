function getTabPlayerId() {
  let id = sessionStorage.getItem('nim_tab_player_id');
  if (!id) {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      id = window.crypto.randomUUID();
    } else {
      id = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    }
    sessionStorage.setItem('nim_tab_player_id', id);
  }
  return id;
}

class NetworkClient {
  constructor() {
    this.playerId = getTabPlayerId();
    this.listeners = new Map();
    this.mode = null; // 'socketio' | 'http-polling'
    this.storage = 'memory';
    this.socket = null;

    this.activeRoomCode = null;
    this.myPlayerIndex = -1;
    this.lastRoomState = null;
    this.lastVersion = 0;

    this._roomPollTimer = null;
    this._matchPollTimer = null;
    this._lobbyPollTimer = null;
    this._roomPollToken = 0;
    this._matchPollToken = 0;
    this._roomMissCount = 0;

    this.readyPromise = this._initTransport();

    window.addEventListener('beforeunload', () => {
      if (this.mode === 'http-polling' && this.activeRoomCode && navigator.sendBeacon) {
        const payload = new Blob([JSON.stringify({ playerId: this.playerId })], {
          type: 'application/json',
        });
        navigator.sendBeacon(`/api/rooms/${this.activeRoomCode}/leave`, payload);
      }
    });
  }

  async _initTransport() {
    try {
      const res = await fetch(`/api/health?playerId=${encodeURIComponent(this.playerId)}`);
      const data = await res.json();
      this.storage = data.storage || 'memory';
      if (data.realtime === 'socketio' && typeof window.io === 'function') {
        this.mode = 'socketio';
        this.socket = window.io();
        this._bindSocketEvents();
        return;
      }
    } catch {
      // Fall back to HTTP polling
    }

    this.mode = 'http-polling';
    this._startLobbyPolling();
  }

  _bindSocketEvents() {
    const forwarded = [
      'lobby:update',
      'room:ready',
      'matchmaking:matched',
      'game:opponent_preview',
      'game:state',
      'game:rematch_status',
      'game:restarted',
      'room:opponent_left',
      'disconnect',
    ];
    for (const event of forwarded) {
      this.socket.on(event, (payload) => this._emitLocal(event, payload));
    }
  }

  _emitLocal(event, payload) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const handler of set) {
      handler(payload);
    }
  }

  async _fetchJson(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    return res.json();
  }

  _startLobbyPolling() {
    if (this._lobbyPollTimer) return;
    const scheduleNext = () => {
      this._lobbyPollTimer = setTimeout(async () => {
        if (!this.activeRoomCode) {
          try {
            const stats = await this._fetchJson(
              `/api/lobby/stats?playerId=${encodeURIComponent(this.playerId)}`
            );
            if (stats?.storage) this.storage = stats.storage;
            this._emitLocal('lobby:update', stats);
          } catch {
            // Ignore transient poll failure
          }
        }
        scheduleNext();
      }, 4500);
    };
    scheduleNext();
  }

  _stopRoomPolling() {
    this._roomPollToken += 1;
    this._roomMissCount = 0;
    if (this._roomPollTimer) {
      clearTimeout(this._roomPollTimer);
      this._roomPollTimer = null;
    }
  }

  _stopMatchPolling() {
    this._matchPollToken += 1;
    if (this._matchPollTimer) {
      clearTimeout(this._matchPollTimer);
      this._matchPollTimer = null;
    }
  }

  _startRoomPolling(roomCode) {
    this._stopRoomPolling();
    const token = this._roomPollToken;

    const pollOnce = async () => {
      if (token !== this._roomPollToken || !this.activeRoomCode || this.activeRoomCode !== roomCode) {
        return;
      }

      try {
        const res = await this._fetchJson(
          `/api/rooms/${encodeURIComponent(roomCode)}?playerId=${encodeURIComponent(this.playerId)}`
        );

        if (token !== this._roomPollToken) return;

        if (res.ok && res.roomState?.status === 'abandoned') {
          this._stopRoomPolling();
          this.activeRoomCode = null;
          this.lastRoomState = null;
          this._emitLocal('room:opponent_left', {
            message: 'Tu oponente abandonó la sala.',
          });
          return;
        }

        if (!res.ok) {
          this._roomMissCount += 1;
          if (this._roomMissCount >= 6) {
            this._stopRoomPolling();
            this.activeRoomCode = null;
            this.lastRoomState = null;
            this._emitLocal('room:opponent_left', {
              message:
                this.storage === 'memory'
                  ? 'Se perdió la sala en el servidor (falta configurar Upstash Redis en Vercel).'
                  : 'La sala ya no está disponible.',
            });
            return;
          }
        } else {
          this._roomMissCount = 0;
          const next = res.roomState;
          if (next.version > this.lastVersion) {
            const prev = this.lastRoomState;
            this.lastRoomState = next;
            this.lastVersion = next.version;

            if (prev?.status === 'waiting' && next.status === 'playing') {
              this._emitLocal('room:ready', { roomState: next });
            } else if (prev?.finished && !next.finished && next.moveCount === 0) {
              this._emitLocal('game:restarted', { roomState: next });
            } else if (next.moveCount !== prev?.moveCount) {
              this._emitLocal('game:state', { roomState: next });
            } else if (
              next.finished &&
              JSON.stringify(next.rematchVotes) !== JSON.stringify(prev?.rematchVotes)
            ) {
              this._emitLocal('game:rematch_status', { rematchVotes: next.rematchVotes });
            }
          }
        }
      } catch {
        // Ignore transient network errors and retry
      }

      if (token === this._roomPollToken && this.activeRoomCode === roomCode) {
        this._roomPollTimer = setTimeout(pollOnce, 750);
      }
    };

    this._roomPollTimer = setTimeout(pollOnce, 750);
  }

  emitAck(event, payload = {}) {
    return new Promise((resolve) => {
      this.socket.emit(event, payload, (response) => {
        resolve(response || { ok: false, error: 'Sin respuesta del servidor.' });
      });
    });
  }

  async getStats() {
    await this.readyPromise;
    if (this.mode === 'socketio') {
      return new Promise((resolve) => {
        this.socket.emit('lobby:stats', (stats) => resolve(stats));
      });
    }
    const stats = await this._fetchJson(
      `/api/lobby/stats?playerId=${encodeURIComponent(this.playerId)}`
    );
    if (stats?.storage) this.storage = stats.storage;
    return stats;
  }

  async createRoom(playerName) {
    await this.readyPromise;
    if (this.mode === 'socketio') {
      return this.emitAck('room:create', { playerName });
    }

    this._stopMatchPolling();
    const res = await this._fetchJson('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({ playerId: this.playerId, playerName }),
    });
    if (res.ok) {
      this.activeRoomCode = res.roomCode;
      this.myPlayerIndex = res.playerIndex;
      this.lastRoomState = res.roomState;
      this.lastVersion = res.roomState.version;
      this._startRoomPolling(res.roomCode);
    }
    return res;
  }

  async joinRoom(roomCode, playerName) {
    await this.readyPromise;
    if (this.mode === 'socketio') {
      return this.emitAck('room:join', { roomCode, playerName });
    }

    this._stopMatchPolling();
    const res = await this._fetchJson('/api/rooms/join', {
      method: 'POST',
      body: JSON.stringify({ roomCode, playerId: this.playerId, playerName }),
    });
    if (res.ok) {
      this.activeRoomCode = res.roomCode;
      this.myPlayerIndex = res.playerIndex;
      this.lastRoomState = res.roomState;
      this.lastVersion = res.roomState.version;
      this._startRoomPolling(res.roomCode);
    }
    return res;
  }

  async findMatch(playerName) {
    await this.readyPromise;
    if (this.mode === 'socketio') {
      return this.emitAck('matchmaking:find', { playerName });
    }

    this._stopMatchPolling();
    const res = await this._fetchJson('/api/matchmaking/find', {
      method: 'POST',
      body: JSON.stringify({ playerId: this.playerId, playerName }),
    });

    if (res.ok && res.matched) {
      this.activeRoomCode = res.roomCode;
      this.myPlayerIndex = res.playerIndex;
      this.lastRoomState = res.roomState;
      this.lastVersion = res.roomState.version;
      this._startRoomPolling(res.roomCode);
      this._emitLocal('matchmaking:matched', {
        roomCode: res.roomCode,
        playerIndex: res.playerIndex,
        roomState: res.roomState,
      });
      return res;
    }

    if (res.ok && res.queued) {
      const token = this._matchPollToken;
      const pollMatch = async () => {
        if (token !== this._matchPollToken) return;
        try {
          const poll = await this._fetchJson(
            `/api/matchmaking/status?playerId=${encodeURIComponent(this.playerId)}`
          );
          if (token !== this._matchPollToken) return;
          if (poll.ok && poll.matched) {
            this._stopMatchPolling();
            this.activeRoomCode = poll.roomCode;
            this.myPlayerIndex = poll.playerIndex;
            this.lastRoomState = poll.roomState;
            this.lastVersion = poll.roomState.version;
            this._startRoomPolling(poll.roomCode);
            this._emitLocal('matchmaking:matched', {
              roomCode: poll.roomCode,
              playerIndex: poll.playerIndex,
              roomState: poll.roomState,
            });
            return;
          }
        } catch {
          // Ignore transient poll error
        }
        if (token === this._matchPollToken) {
          this._matchPollTimer = setTimeout(pollMatch, 800);
        }
      };
      this._matchPollTimer = setTimeout(pollMatch, 800);
    }
    return res;
  }

  async cancelMatch() {
    await this.readyPromise;
    if (this.mode === 'socketio') {
      return this.emitAck('matchmaking:cancel');
    }
    this._stopMatchPolling();
    return this._fetchJson('/api/matchmaking/cancel', {
      method: 'POST',
      body: JSON.stringify({ playerId: this.playerId }),
    });
  }

  async sendPreview(roomCode, rowIndex, stickIndices) {
    // En modo HTTP serverless evitamos saturar con peticiones por cada toque de fósforo
    if (this.mode !== 'socketio') return;
    this.socket.emit('game:preview', { roomCode, rowIndex, stickIndices });
  }

  async sendMove(roomCode, rowIndex, stickIndices) {
    if (this.mode === 'socketio') {
      return this.emitAck('game:move', { roomCode, rowIndex, stickIndices });
    }

    const res = await this._fetchJson(`/api/rooms/${encodeURIComponent(roomCode)}/move`, {
      method: 'POST',
      body: JSON.stringify({ playerId: this.playerId, rowIndex, stickIndices }),
    });
    if (res.ok) {
      this.lastRoomState = res.roomState;
      this.lastVersion = res.roomState.version;
      this._emitLocal('game:state', { roomState: res.roomState });
    }
    return res;
  }

  async requestRematch(roomCode) {
    if (this.mode === 'socketio') {
      return this.emitAck('game:rematch', { roomCode });
    }

    const res = await this._fetchJson(`/api/rooms/${encodeURIComponent(roomCode)}/rematch`, {
      method: 'POST',
      body: JSON.stringify({ playerId: this.playerId }),
    });
    if (res.ok) {
      this.lastRoomState = res.roomState;
      this.lastVersion = res.roomState.version;
      if (res.restarted) {
        this._emitLocal('game:restarted', { roomState: res.roomState });
      } else {
        this._emitLocal('game:rematch_status', {
          rematchVotes: res.roomState.rematchVotes,
        });
      }
    }
    return res;
  }

  async leaveRoom() {
    if (this.mode === 'socketio') {
      this.socket.emit('room:leave');
      return;
    }
    this._stopRoomPolling();
    const code = this.activeRoomCode;
    this.activeRoomCode = null;
    this.lastRoomState = null;
    this.lastVersion = 0;
    if (!code) return;
    try {
      await this._fetchJson(`/api/rooms/${encodeURIComponent(code)}/leave`, {
        method: 'POST',
        body: JSON.stringify({ playerId: this.playerId }),
      });
    } catch {
      // Ignore
    }
  }

  on(event, handler) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(handler);
    return () => {
      const set = this.listeners.get(event);
      if (set) set.delete(handler);
    };
  }
}

export const network = new NetworkClient();
