import Phaser from 'phaser';
import { UI_COLORS } from '../brand';
import { soundEnabled, toggleSound } from '../sound';

const FONT = 'Inter, Segoe UI, sans-serif';

/**
 * Маленькая кнопка «звук вкл/выкл» для титула, выбора уровня и шапки уровня.
 * Настройка общая и живёт в localStorage (см. src/game/sound.ts).
 */
export function createSoundToggle(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width = 150,
  height = 26,
): Phaser.GameObjects.Container {
  const container = scene.add.container(x, y);
  const background = scene.add.graphics();
  const label = scene.add.text(0, 0, '', {
    fontFamily: FONT,
    fontSize: '11px',
    fontStyle: 'bold',
    color: UI_COLORS.inkMuted,
    letterSpacing: 0.6,
  }).setOrigin(0.5);

  const render = (): void => {
    const on = soundEnabled();
    background.clear();
    background.fillStyle(
      Phaser.Display.Color.HexStringToColor(UI_COLORS.surfaceDark).color,
      1,
    );
    background.fillRoundedRect(-width / 2, -height / 2, width, height, height / 2);
    background.lineStyle(
      1,
      Phaser.Display.Color.HexStringToColor(on ? UI_COLORS.success : UI_COLORS.line).color,
      1,
    );
    background.strokeRoundedRect(-width / 2, -height / 2, width, height, height / 2);
    label.setText(on ? '♪ ЗВУК ВКЛ' : '♪ ЗВУК ВЫКЛ');
    label.setColor(on ? UI_COLORS.ink : UI_COLORS.inkMuted);
  };

  container.add([background, label]);
  container.setSize(width, height);
  // Контейнер с origin 0.5: hit-area с нуля совпадает с видимой кнопкой (как в createButton).
  container.setInteractive({
    hitArea: new Phaser.Geom.Rectangle(0, 0, width, height),
    hitAreaCallback: Phaser.Geom.Rectangle.Contains,
    useHandCursor: true,
  });
  container.on('pointerdown', () => {
    toggleSound();
    render();
  });
  render();
  return container;
}
