import { ensureGameTextures } from '../textures.js';
import { network } from '../network.js';
import { sound } from '../sound.js';
import { showToast } from './LobbyScene.js';
import {
  applyMove,
  chooseCpuMove,
  createBoard,
  getRowCounts,
  getTotalRemaining,
} from '/shared/nimLogic.js';

const ROW_Y = [196, 326, 456];
const STICK_SPACING = 76;
const STICK_SCALE = 0.66;

export class GameScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameScene' });
  }

  init(data) {
    this.mode = data.mode || 'cpu'; // 'online' | 'cpu' | 'local'
    this.difficulty = data.difficulty || 'expert';
    this.myPlayerIndex = data.myPlayerIndex ?? 0;
    this.roomState = data.roomState;

    this.selectedRow = -1;
    this.selectedIndices = new Set();
    this.opponentPreview = { rowIndex: -1, stickIndices: [] };
    this.dragAction = null;
    this.dragRow = -1;
    this.isAnimatingMove = false;
    this.cpuTimer = null;
    this.unsubscribers = [];
    this.stickObjects = [[], [], []];
    this.rowBadges = [];
    this.rowQuickBtns = [];
    this.modalContainer = null;
    this.rematchBtnText = null;
    this.rematchStatusText = null;
  }

  create() {
    ensureGameTextures(this);
    this.drawTabletop();
    this.createHud();
    this.createRows();
    this.createBottomControls();
    this.bindInputEvents();

    if (this.mode === 'online') {
      this.bindNetworkEvents();
    }

    this.refreshUI();

    if (this.roomState.finished) {
      this.showEndModal();
    } else {
      this.maybeTriggerCpuTurn();
    }

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cleanup();
    });
  }

  cleanup() {
    if (this.cpuTimer) {
      this.cpuTimer.remove(false);
      this.cpuTimer = null;
    }
    while (this.unsubscribers.length > 0) {
      const off = this.unsubscribers.pop();
      off();
    }
  }

  drawTabletop() {
    const w = 1024;
    const h = 680;
    const g = this.add.graphics();

    // Borde de caoba
    g.fillStyle(0x28160e, 1);
    g.fillRect(0, 0, w, h);

    // Paño verde esmeralda
    g.fillStyle(0x132b22, 1);
    g.fillRoundedRect(20, 20, w - 40, h - 40, 22);

    // Iluminación central suave sobre la mesa
    g.fillStyle(0x19392d, 0.72);
    g.fillEllipse(w / 2, 336, 760, 440);

    // Filigrana del borde del paño
    g.lineStyle(2, 0x5c3b27, 0.9);
    g.strokeRoundedRect(20, 20, w - 40, h - 40, 22);
    g.lineStyle(1, 0xd8b16a, 0.22);
    g.strokeRoundedRect(30, 30, w - 60, h - 60, 18);

    // Bandas tenues para cada fila de fósforos
    ROW_Y.forEach((y) => {
      g.fillStyle(0x0c1d16, 0.35);
      g.fillRoundedRect(175, y - 54, 674, 108, 16);
      g.lineStyle(1, 0xffffff, 0.05);
      g.strokeRoundedRect(175, y - 54, 674, 108, 16);
    });

    // Caja de fósforos decorativa en la esquina inferior izquierda
    this.add.image(105, 608, 'matchbox').setAngle(-7).setScale(0.92);
  }

  createHud() {
    // Tarjeta Jugador 0 (izquierda)
    this.p0Card = this.createPlayerCard(44, 38, 250, 74, 0);
    // Tarjeta Jugador 1 (derecha)
    this.p1Card = this.createPlayerCard(730, 38, 250, 74, 1);

    // Panel central de estado
    const centerBg = this.add.graphics();
    centerBg.fillStyle(0x0b1612, 0.86);
    centerBg.fillRoundedRect(304, 38, 416, 74, 14);
    centerBg.lineStyle(1.5, 0xebbf76, 0.28);
    centerBg.strokeRoundedRect(304, 38, 416, 74, 14);

    this.turnTitleText = this.add
      .text(512, 61, '', {
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#f6efe2',
      })
      .setOrigin(0.5);

    this.subStatusText = this.add
      .text(512, 90, '', {
        fontSize: '13px',
        color: '#c9bca6',
      })
      .setOrigin(0.5);

    if (this.mode === 'online') {
      this.roomPill = this.add
        .text(512, 125, `Sala: ${this.roomState.code}  ·  Copiar enlace`, {
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#fbbf24',
          backgroundColor: '#1f2e27',
          padding: { x: 10, y: 4 },
        })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });

      this.roomPill.on('pointerdown', async () => {
        const url = `${window.location.origin}/?room=${this.roomState.code}`;
        try {
          await navigator.clipboard.writeText(url);
          showToast('Enlace de la sala copiado');
        } catch {
          showToast(`Código: ${this.roomState.code}`);
        }
      });
    }
  }

  createPlayerCard(x, y, w, h, index) {
    const bg = this.add.graphics();
    const nameText = this.add.text(x + 16, y + 14, '', {
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#f6efe2',
    });

    const roleText = this.add.text(x + 16, y + 38, '', {
      fontSize: '12px',
      color: '#b6aa96',
    });

    const scoreBg = this.add.graphics();
    scoreBg.fillStyle(0x23382e, 1);
    scoreBg.fillRoundedRect(x + w - 58, y + 16, 44, 42, 10);

    const scoreText = this.add
      .text(x + w - 36, y + 37, '0', {
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setOrigin(0.5);

    const turnFlame = this.add
      .image(x + w - 74, y + 37, 'flame')
      .setScale(0.52)
      .setVisible(false);

    this.tweens.add({
      targets: turnFlame,
      scaleY: 0.6,
      alpha: 0.82,
      duration: 380,
      yoyo: true,
      repeat: -1,
    });

    return { x, y, w, h, index, bg, nameText, roleText, scoreText, turnFlame };
  }

  createRows() {
    this.roomState.board.forEach((row, rowIndex) => {
      const y = ROW_Y[rowIndex];

      // Etiqueta izquierda de fila
      const pill = this.add.graphics();
      pill.fillStyle(0x0b1612, 0.82);
      pill.fillRoundedRect(46, y - 24, 110, 48, 12);
      pill.lineStyle(1, 0xebbf76, 0.22);
      pill.strokeRoundedRect(46, y - 24, 110, 48, 12);

      this.add
        .text(84, y - 7, `Fila ${rowIndex + 1}`, {
          fontSize: '14px',
          fontStyle: 'bold',
          color: '#e6dccb',
        })
        .setOrigin(0.5);

      const countText = this.add
        .text(134, y, `${row.length}`, {
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#fbbf24',
        })
        .setOrigin(0.5);

      const hintText = this.add
        .text(84, y + 11, 'fósforos', {
          fontSize: '10px',
          color: '#9e917d',
        })
        .setOrigin(0.5);

      this.rowBadges.push({ countText, hintText });

      // Botón rápido "Tomar fila" a la derecha
      const quickBtn = this.createButton(916, y, 110, 36, 'Tomar fila', 0x223a30, '#e6dccb', () => {
        this.selectEntireRow(rowIndex);
      });
      this.rowQuickBtns.push(quickBtn);

      // Fósforos centrados en la fila
      const totalWidth = (row.length - 1) * STICK_SPACING;
      const startX = 512 - totalWidth / 2;
      const sticksInRow = [];

      row.forEach((_present, stickIdx) => {
        const x = startX + stickIdx * STICK_SPACING;

        // Ranura sutil en el paño donde descansa el fósforo
        const slot = this.add.graphics();
        slot.fillStyle(0x091610, 0.5);
        slot.fillRoundedRect(x - 5, y - 42, 10, 88, 4);

        const glow = this.add.image(x, y, 'match-glow').setScale(STICK_SCALE).setAlpha(0);
        const sprite = this.add
          .image(x, y, 'matchstick')
          .setScale(STICK_SCALE)
          .setInteractive({ useHandCursor: true });

        const flame = this.add
          .image(x, y - 58, 'flame')
          .setScale(0.58)
          .setVisible(false);

        this.tweens.add({
          targets: flame,
          scaleX: 0.64,
          scaleY: 0.72,
          duration: 240 + stickIdx * 30,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });

        sprite.on('pointerover', () => {
          if (!this.canInteractWithStick(rowIndex, stickIdx)) return;

          if (this.input.activePointer.isDown && this.dragAction && this.dragRow === rowIndex) {
            this.setStickSelected(rowIndex, stickIdx, this.dragAction === 'select');
          } else if (!this.isStickSelected(rowIndex, stickIdx)) {
            this.tweens.add({
              targets: [sprite, glow],
              y: y - 7,
              duration: 90,
              ease: 'Quad.easeOut',
            });
            glow.setTint(0xfbbf24).setAlpha(0.45);
          }
        });

        sprite.on('pointerout', () => {
          if (!this.isStickSelected(rowIndex, stickIdx)) {
            this.tweens.add({
              targets: [sprite, glow],
              y,
              duration: 110,
              ease: 'Quad.easeOut',
            });
            this.updateStickVisual(rowIndex, stickIdx);
          }
        });

        sprite.on('pointerdown', () => {
          if (!this.canInteractWithStick(rowIndex, stickIdx)) return;

          const currentlySelected = this.isStickSelected(rowIndex, stickIdx);
          const nextSelected = !currentlySelected;
          this.dragRow = rowIndex;
          this.dragAction = nextSelected ? 'select' : 'deselect';
          this.setStickSelected(rowIndex, stickIdx, nextSelected);
        });

        sticksInRow.push({
          baseX: x,
          baseY: y,
          slot,
          glow,
          sprite,
          flame,
        });
      });

      this.stickObjects[rowIndex] = sticksInRow;
    });
  }

  createBottomControls() {
    this.confirmBtn = this.createButton(
      480,
      588,
      276,
      48,
      'Selecciona fósforos',
      0xf59e0b,
      '#1e1002',
      () => this.confirmCurrentSelection()
    );

    this.clearBtn = this.createButton(
      682,
      588,
      106,
      40,
      'Limpiar',
      0x273931,
      '#e6dccb',
      () => this.clearSelection()
    );

    // Botones de utilidad abajo a la derecha
    this.muteBtn = this.createButton(
      852,
      610,
      78,
      36,
      sound.muted ? '🔇' : '🔊',
      0x1d2d26,
      '#f6efe2',
      () => {
        const muted = sound.toggleMute();
        this.muteBtn.label.setText(muted ? '🔇' : '🔊');
      }
    );

    this.exitBtn = this.createButton(
      942,
      610,
      80,
      36,
      'Salir',
      0x3a201d,
      '#ffd3cc',
      () => this.exitToLobby()
    );

    this.lastStickBadge = this.add
      .text(512, 534, '¡Queda 1 fósforo!', {
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#fde68a',
        backgroundColor: '#7c2d12',
        padding: { x: 12, y: 4 },
      })
      .setOrigin(0.5)
      .setVisible(false);
  }

  createButton(x, y, width, height, text, bgColor, textColor, onClick) {
    const container = this.add.container(x, y);
    const bg = this.add.graphics();
    const drawBg = (color, alpha = 1) => {
      bg.clear();
      bg.fillStyle(color, alpha);
      bg.fillRoundedRect(-width / 2, -height / 2, width, height, 11);
      bg.lineStyle(1, 0xffffff, 0.14);
      bg.strokeRoundedRect(-width / 2, -height / 2, width, height, 11);
    };
    drawBg(bgColor);

    const label = this.add
      .text(0, 0, text, {
        fontSize: '15px',
        fontStyle: 'bold',
        color: textColor,
      })
      .setOrigin(0.5);

    container.add([bg, label]);
    container.setSize(width, height);
    container.setInteractive({ useHandCursor: true });

    container.on('pointerover', () => {
      if (container.input && container.input.enabled) {
        container.setScale(1.03);
      }
    });
    container.on('pointerout', () => {
      container.setScale(1);
    });
    container.on('pointerdown', () => {
      if (container.input && container.input.enabled) {
        onClick();
      }
    });

    return {
      container,
      bg,
      label,
      drawBg,
      baseColor: bgColor,
      setEnabled(enabled) {
        if (enabled) {
          container.setInteractive({ useHandCursor: true });
          container.setAlpha(1);
        } else {
          container.disableInteractive();
          container.setAlpha(0.45);
          container.setScale(1);
        }
      },
    };
  }

  bindInputEvents() {
    this.input.on('pointerup', () => {
      this.dragAction = null;
      this.dragRow = -1;
    });

    const onEnterOrSpace = (event) => {
      if (!this.scene.isActive('GameScene')) return;
      if (event.code === 'Enter' || event.code === 'Space') {
        if (this.selectedIndices.size > 0 && this.isHumanTurn()) {
          event.preventDefault();
          this.confirmCurrentSelection();
        }
      }
    };

    window.addEventListener('keydown', onEnterOrSpace);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('keydown', onEnterOrSpace);
    });
  }

  bindNetworkEvents() {
    this.unsubscribers.push(
      network.on('game:opponent_preview', (preview) => {
        this.opponentPreview = preview || { rowIndex: -1, stickIndices: [] };
        this.refreshAllStickVisuals();
      }),
      network.on('game:state', ({ roomState }) => {
        this.handleIncomingState(roomState);
      }),
      network.on('game:rematch_status', ({ rematchVotes }) => {
        this.roomState.rematchVotes = rematchVotes;
        this.updateRematchModalStatus();
      }),
      network.on('game:restarted', ({ roomState }) => {
        this.handleRestartedState(roomState);
      }),
      network.on('room:opponent_left', ({ message }) => {
        this.scene.start('LobbyScene', { notice: message });
      }),
      network.on('disconnect', () => {
        this.scene.start('LobbyScene', { notice: 'Se perdió la conexión con el servidor.' });
      })
    );
  }

  isHumanTurn() {
    if (this.roomState.finished || this.isAnimatingMove) return false;
    if (this.mode === 'local') return true;
    if (this.mode === 'cpu') return this.roomState.turnIndex === 0;
    return this.roomState.turnIndex === this.myPlayerIndex;
  }

  canInteractWithStick(rowIndex, stickIdx) {
    if (!this.isHumanTurn()) return false;
    return Boolean(this.roomState.board[rowIndex]?.[stickIdx]);
  }

  isStickSelected(rowIndex, stickIdx) {
    return this.selectedRow === rowIndex && this.selectedIndices.has(stickIdx);
  }

  setStickSelected(rowIndex, stickIdx, shouldSelect) {
    if (!this.roomState.board[rowIndex]?.[stickIdx]) return;

    if (shouldSelect && this.selectedRow !== rowIndex) {
      this.selectedRow = rowIndex;
      this.selectedIndices.clear();
    }

    if (shouldSelect) {
      this.selectedIndices.add(stickIdx);
    } else if (this.selectedRow === rowIndex) {
      this.selectedIndices.delete(stickIdx);
      if (this.selectedIndices.size === 0) {
        this.selectedRow = -1;
      }
    }

    sound.playSelect(shouldSelect);
    this.refreshAllStickVisuals();
    this.refreshActionButtons();

    if (this.mode === 'online') {
      network.sendPreview(this.roomState.code, this.selectedRow, [...this.selectedIndices]);
    }
  }

  selectEntireRow(rowIndex) {
    if (!this.isHumanTurn()) return;
    const row = this.roomState.board[rowIndex];
    const available = [];
    row.forEach((present, idx) => {
      if (present) available.push(idx);
    });
    if (available.length === 0) return;

    const alreadyAllSelected =
      this.selectedRow === rowIndex && this.selectedIndices.size === available.length;

    if (alreadyAllSelected) {
      this.clearSelection();
      return;
    }

    this.selectedRow = rowIndex;
    this.selectedIndices = new Set(available);
    sound.playSelect(true);
    this.refreshAllStickVisuals();
    this.refreshActionButtons();

    if (this.mode === 'online') {
      network.sendPreview(this.roomState.code, this.selectedRow, [...this.selectedIndices]);
    }
  }

  clearSelection() {
    if (this.selectedIndices.size === 0) return;
    this.selectedRow = -1;
    this.selectedIndices.clear();
    sound.playSelect(false);
    this.refreshAllStickVisuals();
    this.refreshActionButtons();

    if (this.mode === 'online') {
      network.sendPreview(this.roomState.code, -1, []);
    }
  }

  async confirmCurrentSelection() {
    if (!this.isHumanTurn() || this.selectedIndices.size === 0) return;

    const rowIndex = this.selectedRow;
    const stickIndices = [...this.selectedIndices].sort((a, b) => a - b);

    if (this.mode === 'online') {
      this.isAnimatingMove = true;
      this.refreshActionButtons();
      const res = await network.sendMove(this.roomState.code, rowIndex, stickIndices);
      if (!res.ok) {
        this.isAnimatingMove = false;
        showToast(res.error || 'Jugada inválida.');
        this.refreshActionButtons();
      }
      return;
    }

    // Modo CPU o Local 2P
    const currentPlayer = this.roomState.turnIndex;
    const result = applyMove(this.roomState.board, currentPlayer, rowIndex, stickIndices);
    if (!result.valid) {
      showToast(result.error);
      return;
    }

    const nextState = {
      ...this.roomState,
      board: result.board,
      moveCount: this.roomState.moveCount + 1,
      lastMove: { playerIndex: currentPlayer, rowIndex, stickIndices },
    };

    if (result.finished) {
      nextState.finished = true;
      nextState.winnerIndex = result.winnerIndex;
      nextState.loserIndex = result.loserIndex;
      nextState.endReason = result.reason;
      nextState.players = this.roomState.players.map((p, idx) =>
        idx === result.winnerIndex ? { ...p, score: p.score + 1 } : p
      );
    } else {
      nextState.turnIndex = result.nextTurn;
    }

    this.handleIncomingState(nextState);
  }

  handleIncomingState(nextRoomState) {
    const lastMove = nextRoomState.lastMove;
    this.selectedRow = -1;
    this.selectedIndices.clear();
    this.opponentPreview = { rowIndex: -1, stickIndices: [] };
    this.roomState = nextRoomState;

    if (lastMove) {
      this.isAnimatingMove = true;
      this.animateRemovedSticks(lastMove.rowIndex, lastMove.stickIndices, () => {
        this.isAnimatingMove = false;
        this.refreshUI();
        if (this.roomState.finished) {
          this.showEndModal();
        } else {
          this.maybeTriggerCpuTurn();
        }
      });
    } else {
      this.refreshUI();
    }
  }

  animateRemovedSticks(rowIndex, stickIndices, onComplete) {
    sound.playStrike();

    let pending = stickIndices.length;
    if (pending === 0) {
      onComplete();
      return;
    }

    stickIndices.forEach((stickIdx) => {
      const obj = this.stickObjects[rowIndex]?.[stickIdx];
      if (!obj) {
        pending -= 1;
        if (pending === 0) onComplete();
        return;
      }

      obj.glow.setAlpha(0);
      obj.flame.setVisible(true);
      obj.flame.setPosition(obj.baseX, obj.baseY - 66);
      obj.sprite.disableInteractive();

      // Ráfaga de chispas en la cabeza del fósforo
      const emitter = this.add.particles(obj.baseX, obj.baseY - 48, 'spark', {
        speed: { min: 45, max: 145 },
        angle: { min: 205, max: 335 },
        scale: { start: 0.9, end: 0 },
        alpha: { start: 1, end: 0 },
        lifespan: 380,
        emitting: false,
      });
      emitter.explode(11);
      this.time.delayedCall(450, () => emitter.destroy());

      this.tweens.add({
        targets: [obj.sprite, obj.flame],
        y: '-=42',
        alpha: 0,
        angle: Phaser.Math.Between(-12, 12),
        duration: 320,
        ease: 'Cubic.easeIn',
        onComplete: () => {
          obj.sprite.setVisible(false);
          obj.flame.setVisible(false);
          pending -= 1;
          if (pending === 0) onComplete();
        },
      });
    });
  }

  maybeTriggerCpuTurn() {
    if (this.mode !== 'cpu' || this.roomState.finished || this.roomState.turnIndex !== 1) return;

    this.cpuTimer = this.time.delayedCall(720, () => {
      if (!this.scene.isActive('GameScene') || this.roomState.finished) return;
      const move = chooseCpuMove(this.roomState.board, this.difficulty);
      if (move.stickIndices.length === 0) return;

      const result = applyMove(this.roomState.board, 1, move.rowIndex, move.stickIndices);
      if (!result.valid) return;

      const nextState = {
        ...this.roomState,
        board: result.board,
        moveCount: this.roomState.moveCount + 1,
        lastMove: {
          playerIndex: 1,
          rowIndex: move.rowIndex,
          stickIndices: move.stickIndices,
        },
      };

      if (result.finished) {
        nextState.finished = true;
        nextState.winnerIndex = result.winnerIndex;
        nextState.loserIndex = result.loserIndex;
        nextState.endReason = result.reason;
        nextState.players = this.roomState.players.map((p, idx) =>
          idx === result.winnerIndex ? { ...p, score: p.score + 1 } : p
        );
      } else {
        nextState.turnIndex = result.nextTurn;
      }

      this.handleIncomingState(nextState);
    });
  }

  refreshUI() {
    this.refreshPlayerCards();
    this.refreshStatusBanner();
    this.refreshAllStickVisuals();
    this.refreshActionButtons();
  }

  refreshPlayerCards() {
    const cards = [this.p0Card, this.p1Card];
    cards.forEach((card) => {
      const player = this.roomState.players[card.index];
      const isTurn = !this.roomState.finished && this.roomState.turnIndex === card.index;
      const isMe = this.mode === 'online' && card.index === this.myPlayerIndex;

      card.bg.clear();
      card.bg.fillStyle(isTurn ? 0x1a3629 : 0x0b1612, 0.92);
      card.bg.fillRoundedRect(card.x, card.y, card.w, card.h, 14);
      card.bg.lineStyle(isTurn ? 2.5 : 1.5, isTurn ? 0xf59e0b : 0xebbf76, isTurn ? 0.95 : 0.22);
      card.bg.strokeRoundedRect(card.x, card.y, card.w, card.h, 14);

      card.nameText.setText(player ? player.name : 'Esperando...');
      card.scoreText.setText(`${player ? player.score : 0}`);
      card.turnFlame.setVisible(isTurn);

      let subtitle = '';
      if (this.mode === 'online') {
        subtitle = isMe ? 'Tú' : 'Rival en línea';
      } else if (this.mode === 'cpu') {
        subtitle = card.index === 0 ? 'Tú' : 'Inteligencia Artificial';
      } else {
        subtitle = `Jugador ${card.index + 1}`;
      }
      card.roleText.setText(isTurn ? `${subtitle} · Jugando` : subtitle);
    });
  }

  refreshStatusBanner() {
    const remaining = getTotalRemaining(this.roomState.board);
    const activePlayer = this.roomState.players[this.roomState.turnIndex];

    if (this.roomState.finished) {
      const winner = this.roomState.players[this.roomState.winnerIndex];
      this.turnTitleText.setText(`Partida finalizada · Ganó ${winner.name}`);
      this.turnTitleText.setColor('#fbbf24');
    } else if (this.mode === 'local') {
      this.turnTitleText.setText(`Turno de ${activePlayer.name}`);
      this.turnTitleText.setColor('#f6efe2');
    } else if (this.isHumanTurn()) {
      this.turnTitleText.setText('¡Tu turno! Elige fósforos de una fila');
      this.turnTitleText.setColor('#34d399');
    } else if (this.mode === 'cpu') {
      this.turnTitleText.setText(`${activePlayer.name} está pensando...`);
      this.turnTitleText.setColor('#fbbf24');
    } else {
      this.turnTitleText.setText(`Turno de ${activePlayer.name}...`);
      this.turnTitleText.setColor('#fbbf24');
    }

    this.subStatusText.setText(`Fósforos restantes en la mesa: ${remaining}`);
    this.lastStickBadge.setVisible(remaining === 1);
  }

  refreshAllStickVisuals() {
    const counts = getRowCounts(this.roomState.board);

    this.roomState.board.forEach((row, rowIndex) => {
      const badge = this.rowBadges[rowIndex];
      badge.countText.setText(`${counts[rowIndex]}`);
      badge.hintText.setText(counts[rowIndex] === 1 ? 'fósforo' : 'fósforos');

      row.forEach((present, stickIdx) => {
        this.updateStickVisual(rowIndex, stickIdx, present);
      });
    });
  }

  updateStickVisual(rowIndex, stickIdx, forcePresent = null) {
    const present = forcePresent ?? this.roomState.board[rowIndex][stickIdx];
    const obj = this.stickObjects[rowIndex][stickIdx];
    if (!obj) return;

    if (!present) {
      obj.sprite.setVisible(false).disableInteractive();
      obj.glow.setAlpha(0);
      obj.flame.setVisible(false);
      return;
    }

    obj.sprite.setVisible(true).setAlpha(1).setAngle(0);
    if (this.canInteractWithStick(rowIndex, stickIdx)) {
      obj.sprite.setInteractive({ useHandCursor: true });
    } else {
      obj.sprite.disableInteractive();
    }

    const isSelected = this.isStickSelected(rowIndex, stickIdx);
    const isOpponentPreview =
      !this.isHumanTurn() &&
      this.opponentPreview.rowIndex === rowIndex &&
      this.opponentPreview.stickIndices.includes(stickIdx);

    if (isSelected) {
      obj.sprite.setPosition(obj.baseX, obj.baseY - 18);
      obj.glow.setPosition(obj.baseX, obj.baseY - 18).setTint(0xfbbf24).setAlpha(0.95);
      obj.flame.setPosition(obj.baseX, obj.baseY - 76).setVisible(true);
    } else if (isOpponentPreview) {
      obj.sprite.setPosition(obj.baseX, obj.baseY - 10);
      obj.glow.setPosition(obj.baseX, obj.baseY - 10).setTint(0x38bdf8).setAlpha(0.8);
      obj.flame.setVisible(false);
    } else {
      obj.sprite.setPosition(obj.baseX, obj.baseY);
      obj.glow.setPosition(obj.baseX, obj.baseY).setAlpha(0);
      obj.flame.setVisible(false);
    }
  }

  refreshActionButtons() {
    const counts = getRowCounts(this.roomState.board);
    const canAct = this.isHumanTurn();
    const count = this.selectedIndices.size;

    this.rowQuickBtns.forEach((btn, idx) => {
      const enabled = canAct && counts[idx] > 0;
      btn.setEnabled(enabled);
      const allSelected = this.selectedRow === idx && count === counts[idx] && count > 0;
      btn.label.setText(allSelected ? 'Quitar fila' : 'Tomar fila');
    });

    if (!canAct) {
      this.confirmBtn.setEnabled(false);
      this.confirmBtn.label.setText(
        this.roomState.finished ? 'Partida terminada' : 'Esperando turno...'
      );
      this.clearBtn.container.setVisible(false);
      return;
    }

    if (count === 0) {
      this.confirmBtn.setEnabled(false);
      this.confirmBtn.label.setText('Elige 1 o más fósforos');
      this.clearBtn.container.setVisible(false);
    } else {
      this.confirmBtn.setEnabled(true);
      this.confirmBtn.label.setText(
        count === 1 ? 'Retirar 1 fósforo' : `Retirar ${count} fósforos`
      );
      this.clearBtn.container.setVisible(true);
      this.clearBtn.setEnabled(true);
    }
  }

  showEndModal() {
    if (this.modalContainer) {
      this.modalContainer.destroy();
    }

    const winnerIdx = this.roomState.winnerIndex;
    const winner = this.roomState.players[winnerIdx];
    const loser = this.roomState.players[this.roomState.loserIndex];
    const iWon = this.mode === 'local' ? true : winnerIdx === this.myPlayerIndex;

    if (this.mode === 'local' || iWon) {
      sound.playWin();
    } else {
      sound.playLose();
    }

    const container = this.add.container(0, 0).setDepth(50);
    const backdrop = this.add.graphics();
    backdrop.fillStyle(0x050a08, 0.72);
    backdrop.fillRect(0, 0, 1024, 680);
    backdrop.setInteractive(new Phaser.Geom.Rectangle(0, 0, 1024, 680), Phaser.Geom.Rectangle.Contains);

    const card = this.add.graphics();
    card.fillStyle(0x111f1a, 0.97);
    card.fillRoundedRect(262, 168, 500, 336, 20);
    card.lineStyle(2, iWon ? 0xf59e0b : 0xe04632, 0.85);
    card.strokeRoundedRect(262, 168, 500, 336, 20);

    let titleStr = '';
    if (this.mode === 'local') {
      titleStr = `¡Ganó ${winner.name}!`;
    } else {
      titleStr = iWon ? '¡Victoria!' : 'Derrota';
    }

    const title = this.add
      .text(512, 224, titleStr, {
        fontSize: '34px',
        fontStyle: 'bold',
        color: iWon ? '#fbbf24' : '#ff8e7e',
      })
      .setOrigin(0.5);

    const reasonMsg =
      this.roomState.endReason === 'left_one'
        ? `${loser.name} quedó con el último fósforo en la mesa.`
        : `${loser.name} retiró el último fósforo y perdió.`;

    const reason = this.add
      .text(512, 274, reasonMsg, {
        fontSize: '16px',
        color: '#e5dac8',
        align: 'center',
        wordWrap: { width: 430 },
      })
      .setOrigin(0.5);

    const p0 = this.roomState.players[0];
    const p1 = this.roomState.players[1];
    const scoreLine = this.add
      .text(512, 326, `Marcador:  ${p0.name} ${p0.score}  —  ${p1.score} ${p1.name}`, {
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#a7f3d0',
      })
      .setOrigin(0.5);

    const rematchStatus = this.add
      .text(512, 368, '', {
        fontSize: '13px',
        color: '#fde68a',
      })
      .setOrigin(0.5);

    const rematchBtn = this.createButton(
      422,
      434,
      196,
      46,
      this.mode === 'online' ? 'Pedir revancha' : 'Jugar otra vez',
      0x10b981,
      '#052216',
      () => this.handleRematchClick()
    );

    const lobbyBtn = this.createButton(
      628,
      434,
      168,
      46,
      'Volver al Lobby',
      0x2b3e36,
      '#f6efe2',
      () => this.exitToLobby()
    );

    this.rematchBtnObj = rematchBtn;
    this.rematchStatusText = rematchStatus;

    container.add([
      backdrop,
      card,
      title,
      reason,
      scoreLine,
      rematchStatus,
      rematchBtn.container,
      lobbyBtn.container,
    ]);

    container.setAlpha(0);
    this.tweens.add({
      targets: container,
      alpha: 1,
      duration: 220,
    });

    this.modalContainer = container;
    this.updateRematchModalStatus();
  }

  updateRematchModalStatus() {
    if (!this.rematchStatusText || this.mode !== 'online') return;
    const votes = this.roomState.rematchVotes || [];
    const iVoted = votes.includes(this.myPlayerIndex);
    const rivalVoted = votes.includes(1 - this.myPlayerIndex);

    if (iVoted && !rivalVoted) {
      this.rematchStatusText.setText('Esperando a que tu rival acepte la revancha...');
      this.rematchBtnObj.setEnabled(false);
      this.rematchBtnObj.label.setText('Listo ✓');
    } else if (!iVoted && rivalVoted) {
      this.rematchStatusText.setText('¡Tu rival quiere la revancha!');
    } else {
      this.rematchStatusText.setText('');
    }
  }

  async handleRematchClick() {
    if (this.mode === 'online') {
      await network.requestRematch(this.roomState.code);
      if (!this.roomState.rematchVotes.includes(this.myPlayerIndex)) {
        this.roomState.rematchVotes.push(this.myPlayerIndex);
      }
      this.updateRematchModalStatus();
      return;
    }

    // Reinicio inmediato en CPU o Local 2P alternando quién comienza
    const nextStart = 1 - this.roomState.startingPlayer;
    this.handleRestartedState({
      ...this.roomState,
      board: createBoard(),
      startingPlayer: nextStart,
      turnIndex: nextStart,
      finished: false,
      winnerIndex: null,
      loserIndex: null,
      endReason: null,
      moveCount: 0,
      lastMove: null,
      rematchVotes: [],
    });
  }

  handleRestartedState(roomState) {
    if (this.modalContainer) {
      this.modalContainer.destroy();
      this.modalContainer = null;
    }
    this.selectedRow = -1;
    this.selectedIndices.clear();
    this.opponentPreview = { rowIndex: -1, stickIndices: [] };
    this.isAnimatingMove = false;
    this.roomState = roomState;

    this.refreshUI();
    this.maybeTriggerCpuTurn();
  }

  exitToLobby() {
    if (this.mode === 'online') {
      network.leaveRoom();
    }
    this.scene.start('LobbyScene');
  }
}
