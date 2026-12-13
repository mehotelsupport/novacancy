import Phaser from 'phaser';
import { BRAND } from './brand';
import { BootScene } from './scenes/BootScene';
import { LevelSelectScene } from './scenes/LevelSelectScene';
import { PuzzleScene } from './scenes/PuzzleScene';
import { TitleScene } from './scenes/TitleScene';

/** Логическое разрешение игры. Всё верстаем в этих координатах, масштаб делает Phaser. */
export const GAME_WIDTH = 1280;
export const GAME_HEIGHT = 800;

export function createGameConfig(parent: string): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    backgroundColor: BRAND.dark,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    render: {
      antialias: true,
      roundPixels: false,
    },
    scene: [BootScene, TitleScene, LevelSelectScene, PuzzleScene],
  };
}
