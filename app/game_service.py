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
