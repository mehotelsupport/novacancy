"""PWA-иконки из брендового PNG 1024×1024.

Источник — assets/brand/icon-nv.png (эталон, ADR-006). Черновые SVG не используем.
Скрипт нужен только при смене иконки бренда; готовые PNG лежат в public/icons/ и
коммитятся. Требует Pillow: `python -m pip install pillow`.

Запуск из корня репозитория:

    python tools/make-icons.py

Что получается:

| Файл | Назначение |
| --- | --- |
| public/icons/icon-192.png, icon-512.png, icon-1024.png | `purpose: any` — как в бренде, с рамкой |
| public/icons/maskable-192.png, maskable-512.png | `purpose: maskable` — без рамки, запас 20 % под маску |
| public/icons/apple-touch-icon-180.png | iOS «На экран Домой» |

Maskable-версии — это кроп внутренней части без декоративной рамки: Android обрезает
иконку маской (круг/сквиркл), и рамка оказалась бы под обрезом. Контент после кропа
занимает ~62 % ширины, то есть целиком в безопасной зоне маски (80 %).
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "assets" / "brand" / "icon-nv.png"
TARGET = ROOT / "public" / "icons"

# Рамка бренда лежит в 70..954 px; кроп с 80 убирает её и оставляет воздух до маски.
BORDER_INSET = 80


def save(image: Image.Image, size: int, name: str) -> None:
    if image.size != (size, size):
        image = image.resize((size, size), Image.LANCZOS)
    image.save(TARGET / name, format="PNG", optimize=True)
    print(f"{name}: {size}x{size}, {image.mode}, {(TARGET / name).stat().st_size // 1024} КБ")


def main() -> None:
    master = Image.open(SOURCE).convert("RGB")
    if master.size != (1024, 1024):
        raise SystemExit(f"Ожидалась иконка 1024×1024, а там {master.size}")

    inner = (BORDER_INSET, BORDER_INSET, 1024 - BORDER_INSET, 1024 - BORDER_INSET)
    safe = master.crop(inner)

    TARGET.mkdir(parents=True, exist_ok=True)
    save(master, 1024, "icon-1024.png")
    save(master, 512, "icon-512.png")
    save(master, 192, "icon-192.png")
    save(safe, 512, "maskable-512.png")
    save(safe, 192, "maskable-192.png")
    # iOS сам скругляет углы: без прозрачности, рамку тоже убираем.
    save(safe, 180, "apple-touch-icon-180.png")


if __name__ == "__main__":
    main()
