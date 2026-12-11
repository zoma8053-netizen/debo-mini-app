from flask import Flask, jsonify, render_template, request, send_from_directory
from app.config import settings, ANIMATIONS_DIR
from app.models import Base, Player, SessionLocal, engine
from app.security import verify_telegram_init_data
from app.game_service import calculate_pending_reward, claim_rewards, upgrade_station
from app.animation_service import list_animations, ensure_sample_animation
from app.file_service import FILES_DIR, save_uploaded_file, list_project_files

Base.metadata.create_all(bind=engine)
ensure_sample_animation()

app = Flask(__name__, template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 15 * 1024 * 1024  # حد أقصى 15 ميجابايت للملف


def get_or_create_player(db, init_data: str) -> Player:
    tg_user = verify_telegram_init_data(init_data, settings.BOT_TOKEN)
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
def index():
    return render_template("index.html")


@app.get("/health")
def health():
    return jsonify({"status": "ok", "project": "Debo Mini App", "currency": "DBO"})


@app.get("/media/animations/<path:filename>")
def serve_animation(filename: str):
    return send_from_directory(str(ANIMATIONS_DIR), filename)


@app.get("/media/files/<path:filename>")
def serve_file(filename: str):
    return send_from_directory(str(FILES_DIR), filename, as_attachment=False)


@app.get("/api/animations")
def get_animations():
    return jsonify({"animations": list_animations()})


@app.get("/api/files")
def get_files():
    return jsonify({"files": list_project_files()})


@app.post("/api/files/upload")
def upload_file():
    if "file" not in request.files:
        return jsonify({"detail": "حقل file مطلوب للرفع"}), 400
    try:
        saved = save_uploaded_file(request.files["file"])
        return jsonify({"ok": True, "file": saved, "files": list_project_files()}), 201
    except ValueError as e:
        return jsonify({"detail": str(e)}), 400


@app.post("/api/profile")
def get_profile():
    data = request.get_json(silent=True) or {}
    init_data = data.get("init_data", "")
    db = SessionLocal()
    try:
        player = get_or_create_player(db, init_data)
        pending, max_capacity = calculate_pending_reward(player)
        return jsonify({
            "telegram_id": player.telegram_id,
            "first_name": player.first_name,
            "balance": player.balance,
            "pending_reward": pending,
            "max_capacity": max_capacity,
            "rate_per_hour": player.rate_per_hour,
            "station_level": player.station_level,
            "animations": list_animations(),
            "files": list_project_files(),
        })
    except ValueError as e:
        return jsonify({"detail": str(e)}), 401
    finally:
        db.close()


@app.post("/api/claim")
def api_claim():
    data = request.get_json(silent=True) or {}
    init_data = data.get("init_data", "")
    db = SessionLocal()
    try:
        player = get_or_create_player(db, init_data)
        return jsonify(claim_rewards(db, player))
    except ValueError as e:
        return jsonify({"detail": str(e)}), 401
    finally:
        db.close()


@app.post("/api/upgrade")
def api_upgrade():
    data = request.get_json(silent=True) or {}
    init_data = data.get("init_data", "")
    db = SessionLocal()
    try:
        player = get_or_create_player(db, init_data)
        return jsonify(upgrade_station(db, player))
    except ValueError as e:
        return jsonify({"detail": str(e)}), 400
    finally:
        db.close()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000, debug=False)
