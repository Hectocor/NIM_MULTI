import { ensureGameTextures } from '../textures.js';
import { network } from '../network.js';
import { createBoard } from '/shared/nimLogic.js';

export function showToast(message, durationMs = 2400) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.classList.add('hidden');
  }, durationMs);
}

export class LobbyScene extends Phaser.Scene {
  constructor() {
    super({ key: 'LobbyScene' });
    this.unsubscribers = [];
    this.domBound = false;
    this.pendingRoomCode = null;
  }

  create(data = {}) {
    ensureGameTextures(this);
    this.drawBackground();

    const overlay = document.getElementById('lobby-overlay');
    overlay.classList.remove('hidden');

    this.resetLobbyViews();
    this.bindDomEvents();
    this.bindNetworkEvents();

    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      const codeInput = document.getElementById('room-code-input');
      codeInput.value = inviteCode.toUpperCase().slice(0, 6);
    }

    if (data.notice) {
      this.showError(data.notice);
    }

    network.getStats().then((stats) => this.updateStats(stats));

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cleanupNetworkEvents();
      overlay.classList.add('hidden');
    });
  }

  drawBackground() {
    const { width: w, height: h } = this.scale;
    if (this.bgGroup) {
      this.bgGroup.destroy(true);
    }
    this.bgGroup = this.add.group();

    const g = this.add.graphics();
    // Marco de madera oscura
    g.fillStyle(0x2a1810, 1);
    g.fillRect(0, 0, w, h);

    // Paño verde esmeralda oscuro
    const pad = w < 700 ? 14 : 24;
    g.fillStyle(0x132b22, 1);
    g.fillRoundedRect(pad, pad, w - pad * 2, h - pad * 2, 22);
    g.lineStyle(3, 0x4e3222, 0.9);
    g.strokeRoundedRect(pad, pad, w - pad * 2, h - pad * 2, 22);
    this.bgGroup.add(g);

    // Abanico decorativo de fósforos en las esquinas
    const decorPositions = [
      { x: 96, y: h - 108, angle: -24 },
      { x: 130, y: h - 94, angle: -8 },
      { x: 164, y: h - 90, angle: 8 },
      { x: w - 150, y: 112, angle: 158 },
      { x: w - 116, y: 126, angle: 175 },
      { x: w - 84, y: 146, angle: 192 },
    ];

    decorPositions.forEach((p, idx) => {
      const stick = this.add.image(p.x, p.y, 'matchstick').setAlpha(0.32).setScale(0.82);
      stick.setAngle(p.angle);
      this.bgGroup.add(stick);
      this.tweens.add({
        targets: stick,
        y: p.y - 6,
        duration: 2400 + idx * 250,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    });

    const box = this.add.image(102, 98, 'matchbox').setAngle(-12).setAlpha(0.42);
    this.bgGroup.add(box);
  }

  handleOrientationChange() {
    this.drawBackground();
  }

  getPlayerName() {
    const input = document.getElementById('player-name');
    const saved = input.value.trim();
    if (saved) {
      localStorage.setItem('nim_player_name', saved);
      return saved;
    }
    return 'Jugador';
  }

  resetLobbyViews() {
    document.getElementById('lobby-main-view').classList.remove('hidden');
    document.getElementById('lobby-waiting-view').classList.add('hidden');
    document.getElementById('room-code-display').classList.add('hidden');
    document.getElementById('lobby-error').classList.add('hidden');

    const savedName = localStorage.getItem('nim_player_name');
    const nameInput = document.getElementById('player-name');
    if (savedName && !nameInput.value) {
      nameInput.value = savedName;
    }
  }

  showWaitingView({ title, desc, roomCode = null }) {
    document.getElementById('lobby-main-view').classList.add('hidden');
    document.getElementById('lobby-waiting-view').classList.remove('hidden');
    document.getElementById('lobby-error').classList.add('hidden');

    document.getElementById('waiting-title').textContent = title;
    document.getElementById('waiting-desc').textContent = desc;

    const codeBox = document.getElementById('room-code-display');
    if (roomCode) {
      this.pendingRoomCode = roomCode;
      document.getElementById('room-code-text').textContent = roomCode;
      codeBox.classList.remove('hidden');
    } else {
      this.pendingRoomCode = null;
      codeBox.classList.add('hidden');
    }
  }

  showError(msg) {
    const el = document.getElementById('lobby-error');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  updateStats(stats) {
    if (!stats) return;
    const onlineEl = document.getElementById('stat-online');
    const roomsEl = document.getElementById('stat-rooms');
    const warnEl = document.getElementById('storage-warning');
    if (onlineEl) onlineEl.textContent = `● En línea: ${stats.onlineCount}`;
    if (roomsEl) roomsEl.textContent = `Salas activas: ${stats.activeRooms}`;
    if (warnEl) {
      const needsRedis = network.mode === 'http-polling' && stats.storage === 'memory';
      warnEl.classList.toggle('hidden', !needsRedis);
    }
  }

  bindDomEvents() {
    if (this.domBound) return;
    this.domBound = true;

    const btnQuick = document.getElementById('btn-quick-match');
    const btnCreate = document.getElementById('btn-create-room');
    const btnJoin = document.getElementById('btn-join-room');
    const btnCpuCasual = document.getElementById('btn-cpu-casual');
    const btnCpuExpert = document.getElementById('btn-cpu-expert');
    const btnLocal2p = document.getElementById('btn-local-2p');
    const btnCancel = document.getElementById('btn-cancel-wait');
    const btnCopy = document.getElementById('btn-copy-link');
    const codeInput = document.getElementById('room-code-input');

    btnQuick.addEventListener('click', async () => {
      if (!this.scene.isActive('LobbyScene')) return;
      const playerName = this.getPlayerName();
      this.showWaitingView({
        title: 'Buscando rival en línea...',
        desc: 'Te emparejaremos automáticamente en cuanto otro jugador se conecte.',
      });

      const res = await network.findMatch(playerName);
      if (!res.ok) {
        this.resetLobbyViews();
        this.showError(res.error || 'No se pudo iniciar la búsqueda.');
      }
    });

    btnCreate.addEventListener('click', async () => {
      if (!this.scene.isActive('LobbyScene')) return;
      const playerName = this.getPlayerName();
      const res = await network.createRoom(playerName);
      if (!res.ok) {
        this.showError(res.error || 'No se pudo crear la sala.');
        return;
      }

      this.pendingRoomState = res.roomState;
      this.pendingPlayerIndex = res.playerIndex;
      this.showWaitingView({
        title: 'Sala privada lista',
        desc: 'Comparte el código o copia el enlace para invitar a tu oponente.',
        roomCode: res.roomCode,
      });
    });

    const handleJoin = async () => {
      if (!this.scene.isActive('LobbyScene')) return;
      const code = codeInput.value.trim().toUpperCase();
      if (!code) {
        this.showError('Ingresa el código de la sala.');
        return;
      }
      const res = await network.joinRoom(code, this.getPlayerName());
      if (!res.ok) {
        this.showError(res.error || 'No se pudo unir a la sala.');
        return;
      }
      this.startOnlineGame(res.roomState, res.playerIndex);
    };

    btnJoin.addEventListener('click', handleJoin);
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleJoin();
    });

    btnCancel.addEventListener('click', () => {
      network.cancelMatch();
      network.leaveRoom();
      this.resetLobbyViews();
    });

    btnCopy.addEventListener('click', async () => {
      if (!this.pendingRoomCode) return;
      const shareUrl = `${window.location.origin}/?room=${this.pendingRoomCode}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        showToast('Enlace de invitación copiado');
      } catch {
        showToast(`Código de sala: ${this.pendingRoomCode}`);
      }
    });

    btnCpuCasual.addEventListener('click', () => {
      if (!this.scene.isActive('LobbyScene')) return;
      this.startOfflineGame('cpu', 'casual');
    });

    btnCpuExpert.addEventListener('click', () => {
      if (!this.scene.isActive('LobbyScene')) return;
      this.startOfflineGame('cpu', 'expert');
    });

    btnLocal2p.addEventListener('click', () => {
      if (!this.scene.isActive('LobbyScene')) return;
      this.startOfflineGame('local');
    });
  }

  bindNetworkEvents() {
    this.cleanupNetworkEvents();

    this.unsubscribers.push(
      network.on('lobby:update', (stats) => this.updateStats(stats)),
      network.on('room:ready', ({ roomState }) => {
        if (!this.scene.isActive('LobbyScene')) return;
        this.startOnlineGame(roomState, this.pendingPlayerIndex ?? 0);
      }),
      network.on('matchmaking:matched', ({ roomState, playerIndex }) => {
        if (!this.scene.isActive('LobbyScene')) return;
        this.startOnlineGame(roomState, playerIndex);
      })
    );
  }

  cleanupNetworkEvents() {
    while (this.unsubscribers.length > 0) {
      const off = this.unsubscribers.pop();
      off();
    }
  }

  startOnlineGame(roomState, playerIndex) {
    // Limpiar query param ?room si existía
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    this.scene.start('GameScene', {
      mode: 'online',
      myPlayerIndex: playerIndex,
      roomState,
    });
  }

  startOfflineGame(mode, difficulty = 'expert') {
    const p1 = this.getPlayerName();
    const p2 = mode === 'cpu' ? (difficulty === 'expert' ? 'CPU Experto' : 'CPU Casual') : 'Jugador 2';

    this.scene.start('GameScene', {
      mode,
      difficulty,
      myPlayerIndex: 0,
      roomState: {
        code: mode === 'cpu' ? 'VS-CPU' : 'LOCAL',
        status: 'playing',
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
        players: [
          { name: p1, score: 0, connected: true },
          { name: p2, score: 0, connected: true },
        ],
      },
    });
  }
}
