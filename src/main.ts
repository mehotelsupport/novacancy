import './styles.css';
import Phaser from 'phaser';
import { createGameConfig } from './game/config';

const game = new Phaser.Game(createGameConfig('game'));

window.addEventListener('beforeunload', () => {
  game.destroy(true);
});
