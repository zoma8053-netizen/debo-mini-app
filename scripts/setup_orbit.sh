#!/data/data/com.termux/files/usr/bin/bash
set -e

PROJECT_DIR="$HOME/orbit_tma_project"

echo "=========================================="
echo "1. إنشاء مجلد المشروع والصور المتحركة"
echo "=========================================="
rm -rf "$PROJECT_DIR"
mkdir -p "$PROJECT_DIR/app/media/animations"
cd "$PROJECT_DIR"

echo "=========================================="
echo "2. تحديث حزم Termux وتثبيت Python و SQLite"
echo "=========================================="
pkg update -y && pkg upgrade -y
pkg install -y python sqlite libffi openssl libjpeg-turbo zlib

echo "=========================================="
echo "3. تثبيت مكتبات Python المطلوبة"
echo "=========================================="
pip install --upgrade pip
pip install fastapi==0.115.0 uvicorn==0.30.6 sqlalchemy==2.0.35 pydantic==2.9.2 python-dotenv==1.0.1 pillow==10.4.0

echo "=========================================="
echo "4. إنشاء ملفات المشروع"
echo "=========================================="
touch app/__init__.py app/media/__init__.py

cat << 'PYEOF' > .env.example
BOT_TOKEN=123456789:AAF_replace_with_your_real_bot_token
DATABASE_URL=sqlite:///./orbit_game.db
MAX_STORAGE_HOURS=6.0
BASE_RATE_PER_HOUR=25.0
PYEOF

cat << 'PYEOF' > app/config.py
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
PYEOF

cat << 'PYEOF' > app/security.py
import hashlib
import hmac
import json
import time
from urllib.parse import parse_qsl


def verify_telegram_init_data(init_data: str, bot_token: str, max_age_seconds: int = 86400) -> dict:
    if not init_data:
        raise ValueError("initData فارغ.")

    parsed = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = parsed.pop("hash", None)
    if not received_hash:
        raise ValueError("مفتاح التحقق hash غير موجود.")

    auth_date_raw = parsed.get("auth_date")
    if not auth_date_raw:
        raise ValueError("تاريخ المصادقة auth_date غير موجود.")

    auth_date = int(auth_date_raw)
    if int(time.time()) - auth_date > max_age_seconds:
        raise ValueError("انتهت صلاحية بيانات الجلسة (initData منتهية).")

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    calculated_hash = hmac.new(
        secret_key,
        data_check_string.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(calculated_hash, received_hash):
        raise ValueError("توقيع بيانات تليجرام غير صحيح.")

    user_json = parsed.get("user")
    if not user_json:
        raise ValueError("بيانات المستخدم غير موجودة.")

    return json.loads(user_json)
PYEOF

cat << 'PYEOF' > app/models.py
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Float, DateTime, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

engine = create_engine(
    settings.DATABASE_URL,
    connect_args={"check_same_thread": False} if settings.DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Player(Base):
    __tablename__ = "players"

    id = Column(Integer, primary_key=True, index=True)
    telegram_id = Column(Integer, unique=True, index=True, nullable=False)
    username = Column(String(100), nullable=True)
    first_name = Column(String(150), nullable=True)

    balance = Column(Float, default=0.0, nullable=False)
    rate_per_hour = Column(Float, default=settings.BASE_RATE_PER_HOUR, nullable=False)
    max_storage_hours = Column(Float, default=settings.MAX_STORAGE_HOURS, nullable=False)
    station_level = Column(Integer, default=1, nullable=False)

    last_claim_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
PYEOF

cat << 'PYEOF' > app/schemas.py
from pydantic import BaseModel


class AuthRequest(BaseModel):
    init_data: str
PYEOF

cat << 'PYEOF' > app/game_service.py
from datetime import datetime, timezone
from sqlalchemy.orm import Session
from app.models import Player


def ensure_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def calculate_pending_reward(player: Player, now: datetime | None = None) -> tuple[float, float]:
    current_time = now or datetime.now(timezone.utc)
    last_claim = ensure_aware(player.last_claim_at)

    elapsed_seconds = max(0.0, (current_time - last_claim).total_seconds())
    elapsed_hours = elapsed_seconds / 3600.0

    effective_hours = min(elapsed_hours, float(player.max_storage_hours))
    pending = round(effective_hours * float(player.rate_per_hour), 4)
    max_capacity = round(float(player.max_storage_hours) * float(player.rate_per_hour), 4)
    return pending, max_capacity


def claim_rewards(db: Session, player: Player) -> dict:
    now = datetime.now(timezone.utc)
    pending, _ = calculate_pending_reward(player, now)

    player.balance = round(float(player.balance) + pending, 4)
    player.last_claim_at = now
    db.commit()
    db.refresh(player)

    return {
        "claimed": pending,
        "balance": player.balance,
        "rate_per_hour": player.rate_per_hour,
    }


def upgrade_station(db: Session, player: Player) -> dict:
    now = datetime.now(timezone.utc)
    pending, _ = calculate_pending_reward(player, now)
    player.balance = round(float(player.balance) + pending, 4)
    player.last_claim_at = now

    upgrade_cost = round(100.0 * (1.5 ** (player.station_level - 1)), 2)
    if player.balance < upgrade_cost:
        db.rollback()
        raise ValueError(f"الرصيد غير كافٍ للترقية. المطلوب: {upgrade_cost}")

    player.balance = round(player.balance - upgrade_cost, 4)
    player.station_level += 1
    player.rate_per_hour = round(player.rate_per_hour * 1.25, 2)

    db.commit()
    db.refresh(player)
    return {
        "station_level": player.station_level,
        "new_balance": player.balance,
        "new_rate_per_hour": player.rate_per_hour,
        "next_upgrade_cost": round(100.0 * (1.5 ** (player.station_level - 1)), 2),
    }
PYEOF

cat << 'PYEOF' > app/animation_service.py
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
PYEOF

cat << 'PYEOF' > app/main.py
from fastapi import FastAPI, Depends, HTTPException
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from app.config import settings, ANIMATIONS_DIR
from app.models import Base, Player, SessionLocal, engine
from app.schemas import AuthRequest
from app.security import verify_telegram_init_data
from app.game_service import calculate_pending_reward, claim_rewards, upgrade_station
from app.animation_service import list_animations, ensure_sample_animation

Base.metadata.create_all(bind=engine)
ensure_sample_animation()

app = FastAPI(title="ORBIT Mini App Backend")
app.mount("/media/animations", StaticFiles(directory=str(ANIMATIONS_DIR)), name="animations")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_or_create_player(db: Session, init_data: str) -> Player:
    try:
        tg_user = verify_telegram_init_data(init_data, settings.BOT_TOKEN)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))

    tg_id = int(tg_user["id"])
    player = db.query(Player).filter(Player.telegram_id == tg_id).first()
    if not player:
        player = Player(
            telegram_id=tg_id,
            username=tg_user.get("username"),
            first_name=tg_user.get("first_name"),
        )
        db.add(player)
        db.commit()
        db.refresh(player)
    return player


@app.get("/")
def root():
    return {"status": "ok", "project": "ORBIT Mini App Backend"}


@app.get("/api/animations")
def get_animations():
    return {"animations": list_animations()}


@app.post("/api/profile")
def get_profile(payload: AuthRequest, db: Session = Depends(get_db)):
    player = get_or_create_player(db, payload.init_data)
    pending, max_capacity = calculate_pending_reward(player)
    return {
        "telegram_id": player.telegram_id,
        "first_name": player.first_name,
        "balance": player.balance,
        "pending_reward": pending,
        "max_capacity": max_capacity,
        "rate_per_hour": player.rate_per_hour,
        "station_level": player.station_level,
        "animations": list_animations(),
    }


@app.post("/api/claim")
def api_claim(payload: AuthRequest, db: Session = Depends(get_db)):
    player = get_or_create_player(db, payload.init_data)
    return claim_rewards(db, player)


@app.post("/api/upgrade")
def api_upgrade(payload: AuthRequest, db: Session = Depends(get_db)):
    player = get_or_create_player(db, payload.init_data)
    try:
        return upgrade_station(db, player)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
PYEOF

cat << 'PYEOF' > run.py
import uvicorn

if __name__ == "__main__":
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=False)
PYEOF

echo "=========================================="
echo "5. تجهيز ملف .env"
echo "=========================================="
if [ ! -f .env ]; then
    cp .env.example .env
fi

read -r -p "أدخل BOT_TOKEN الخاص ببوت تليجرام (أو اضغط Enter للتعديل لاحقاً): " INPUT_TOKEN
if [ -n "$INPUT_TOKEN" ]; then
    sed -i "s|^BOT_TOKEN=.*|BOT_TOKEN=$INPUT_TOKEN|" .env
    echo "تم حفظ BOT_TOKEN في ملف .env"
    echo "=========================================="
    echo "6. تشغيل السيرفر على المنفذ 8000"
    echo "=========================================="
    python run.py
else
    echo ""
    echo "تم إنشاء المشروع بنجاح في: $PROJECT_DIR"
    echo "عدّل BOT_TOKEN داخل ملف .env ثم شغّل السيرفر بالأمر:"
    echo "cd $PROJECT_DIR && nano .env && python run.py"
fi
