import './styles.css';
import Phaser from 'phaser';
import { createGameConfig } from './game/config';

const game = new Phaser.Game(createGameConfig('game'));

// Отладочный доступ из консоли браузера: состояние сцены и её данные.
(window as unknown as { __NV_GAME__: Phaser.Game }).__NV_GAME__ = game;

window.addEventListener('beforeunload', () => {
  game.destroy(true);
});
