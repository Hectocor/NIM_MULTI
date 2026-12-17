import { LobbyScene } from './scenes/LobbyScene.js';
import { GameScene } from './scenes/GameScene.js';

export function getViewportLayout() {
  const isPortrait = window.innerHeight > window.innerWidth;
  return isPortrait
    ? { width: 540, height: 920, isPortrait: true }
    : { width: 1024, height: 680, isPortrait: false };
}

const initial = getViewportLayout();

const config = {
  type: Phaser.AUTO,
  parent: 'game-root',
  width: initial.width,
  height: initial.height,
  backgroundColor: '#0d1612',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [LobbyScene, GameScene],
};

const game = new Phaser.Game(config);
window.nimGame = game;

let currentOrientation = initial.isPortrait;
let resizeTimer = null;

window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const next = getViewportLayout();
    if (next.isPortrait === currentOrientation) return;
    currentOrientation = next.isPortrait;

    game.scale.setGameSize(next.width, next.height);
    game.scale.refresh();

    if (game.scene.isActive('GameScene')) {
      game.scene.getScene('GameScene').handleOrientationChange();
    } else if (game.scene.isActive('LobbyScene')) {
      game.scene.getScene('LobbyScene').handleOrientationChange();
    }
  }, 150);
});
