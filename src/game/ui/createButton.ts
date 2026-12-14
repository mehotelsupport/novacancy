import Phaser from 'phaser';
import { playSound } from '../sound';

export interface ButtonOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  fillColor: string;
  textColor: string;
  borderColor?: string;
  fontSize?: number;
  radius?: number;
  onClick: () => void;
}

export interface ButtonHandle {
  container: Phaser.GameObjects.Container;
  setEnabled: (enabled: boolean) => void;
}

/** Общая кнопка с единым hit-area, курсором и отключённым состоянием. */
export function createButton(scene: Phaser.Scene, options: ButtonOptions): ButtonHandle {
  const {
    x, y, width, height, label, fillColor, textColor, borderColor,
    fontSize = 16, radius = 10, onClick,
  } = options;
  const container = scene.add.container(x, y);
  const background = scene.add.graphics();
  const fill = Phaser.Display.Color.HexStringToColor(fillColor).color;
  background.fillStyle(fill, 1);
  background.fillRoundedRect(-width / 2, -height / 2, width, height, radius);
  if (borderColor) {
    background.lineStyle(1.5, Phaser.Display.Color.HexStringToColor(borderColor).color, 1);
    background.strokeRoundedRect(-width / 2, -height / 2, width, height, radius);
  }
  const text = scene.add.text(0, 0, label, {
    fontFamily: 'Inter, Segoe UI, sans-serif',
    fontSize: `${fontSize}px`,
    fontStyle: 'bold',
    color: textColor,
  }).setOrigin(0.5);
  container.add([background, text]);
  container.setSize(width, height);

  // У контейнера origin 0.5, поэтому локальные координаты смещены на половину размера:
  // hit-area (0,0,w,h) совпадает с видимой кнопкой.
  const hitArea = new Phaser.Geom.Rectangle(0, 0, width, height);
  const setEnabled = (enabled: boolean): void => {
    container.setAlpha(enabled ? 1 : 0.4);
    if (enabled) {
      container.setInteractive({ hitArea, hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true });
    } else {
      container.disableInteractive();
    }
  };
  // Лёгкое нажатие: короткий звук и «продавливание» кнопки. Не блокирует onClick.
  container.on('pointerdown', () => {
    playSound('tap');
    scene.tweens.add({
      targets: container,
      scaleX: 0.96,
      scaleY: 0.96,
      duration: 70,
      yoyo: true,
      ease: 'Sine.easeOut',
    });
  });
  container.on('pointerdown', onClick);
  setEnabled(true);
  return { container, setEnabled };
}
