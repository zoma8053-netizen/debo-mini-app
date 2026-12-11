import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
ANIMATIONS_DIR = BASE_DIR / "app" / "media" / "animations"
ANIMATIONS_DIR.mkdir(parents=True, exist_ok=True)


class Settings:
    BOT_TOKEN: str = os.getenv("BOT_TOKEN", "").strip()
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./orbit_game.db").strip()
    MAX_STORAGE_HOURS: float = float(os.getenv("MAX_STORAGE_HOURS", "6.0"))
    BASE_RATE_PER_HOUR: float = float(os.getenv("BASE_RATE_PER_HOUR", "25.0"))


settings = Settings()
if not settings.BOT_TOKEN:
    raise RuntimeError("BOT_TOKEN غير مضبوط. عدّل ملف .env أولاً.")
