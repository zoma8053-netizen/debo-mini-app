import os
import re
from flask import Blueprint, jsonify, request

wallet_bp = Blueprint("wallet_ton", __name__, url_prefix="/api/wallet")

TON_NETWORK = os.getenv("TON_NETWORK", "mainnet")
TON_TREASURY_ADDRESS = os.getenv("TON_TREASURY_ADDRESS", "")
DBO_JETTON_MASTER = os.getenv("DBO_JETTON_MASTER", "")
TONCENTER_API_URL = os.getenv(
    "TONCENTER_API_URL",
    "https://toncenter.com/api/v2"
    if os.getenv("TON_NETWORK", "mainnet") == "mainnet"
    else "https://testnet.toncenter.com/api/v2",
)

TON_ADDRESS_PATTERN = re.compile(r"^(EQ|UQ|0:|kQ|Ef)[A-Za-z0-9_-]{46}$")


def is_valid_ton_address(address: str) -> bool:
  if not address or not isinstance(address, str):
    return False
  return bool(TON_ADDRESS_PATTERN.match(address.strip()))


def bind_user_wallet(db_session, user_model, telegram_id: int, ton_address: str):
  clean_addr = ton_address.strip()
  if not is_valid_ton_address(clean_addr):
    return None, "صيغة عنوان محفظة TON غير صحيحة"

  user = db_session.query(user_model).filter_by(telegram_id=telegram_id).first()
  if not user:
    return None, "المستخدم غير موجود"

  user.ton_address = clean_addr
  db_session.commit()
  return user, None


@wallet_bp.get("/status")
def wallet_status():
  telegram_id = request.args.get("telegram_id", type=int)
  return jsonify({
      "ok": True,
      "telegram_id": telegram_id,
      "network": TON_NETWORK,
      "treasury_configured": bool(TON_TREASURY_ADDRESS),
      "dbo_jetton_configured": bool(DBO_JETTON_MASTER),
      "toncenter_url": TONCENTER_API_URL,
  })


@wallet_bp.post("/connect")
def connect_wallet():
  data = request.get_json(silent=True) or {}
  address = (data.get("ton_address") or "").strip()
  if not is_valid_ton_address(address):
    return (
        jsonify({"ok": False, "error": "يرجى إدخال عنوان محفظة TON صالح."}),
        400,
    )

  return jsonify({
      "ok": True,
      "ton_address": address,
      "network": TON_NETWORK,
      "message": "تم التحقق من عنوان المحفظة وجاهز للحفظ في حساب المستخدم.",
  })
