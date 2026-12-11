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
