from pathlib import Path
from PIL import Image, ImageDraw
from app.config import ANIMATIONS_DIR

ALLOWED_ANIMATION_EXTS = {".gif", ".webp"}


def ensure_sample_animation() -> Path:
    sample_path = ANIMATIONS_DIR / "orbit_pulse.gif"
    if sample_path.exists():
        return sample_path

    frames: list[Image.Image] = []
    width, height = 240, 240
    radii = [28, 44, 62, 80, 62, 44]

    for r in radii:
        img = Image.new("RGBA", (width, height), (12, 18, 32, 255))
        draw = ImageDraw.Draw(img)
        cx, cy = width // 2, height // 2
        draw.ellipse((cx - 88, cy - 88, cx + 88, cy + 88), outline=(37, 99, 235, 255), width=3)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(59, 130, 246, 255))
        frames.append(img.convert("P", palette=Image.ADAPTIVE))

    frames[0].save(
        sample_path,
        save_all=True,
        append_images=frames[1:],
        duration=120,
        loop=0,
    )
    return sample_path


def list_animations() -> list[dict]:
    ensure_sample_animation()
    items = []
    for file_path in sorted(ANIMATIONS_DIR.iterdir()):
        if file_path.is_file() and file_path.suffix.lower() in ALLOWED_ANIMATION_EXTS:
            items.append(
                {
                    "name": file_path.name,
                    "type": file_path.suffix.lower().lstrip("."),
                    "url": f"/media/animations/{file_path.name}",
                }
            )
    return items
