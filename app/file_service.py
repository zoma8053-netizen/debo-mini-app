from pathlib import Path
from werkzeug.utils import secure_filename
from app.config import BASE_DIR

FILES_DIR = BASE_DIR / "app" / "media" / "files"
FILES_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_FILE_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp",
    ".pdf", ".txt", ".json", ".csv", ".zip"
}


def is_allowed_file(filename: str) -> bool:
    ext = Path(filename).suffix.lower()
    return ext in ALLOWED_FILE_EXTS


def save_uploaded_file(file_storage) -> dict:
    if not file_storage or not file_storage.filename:
        raise ValueError("لم يتم اختيار ملف.")

    safe_name = secure_filename(file_storage.filename)
    if not safe_name:
        raise ValueError("اسم الملف غير صالح.")

    if not is_allowed_file(safe_name):
        raise ValueError("امتداد الملف غير مسموح به.")

    target = FILES_DIR / safe_name
    counter = 1
    stem = Path(safe_name).stem
    suffix = Path(safe_name).suffix
    while target.exists():
        target = FILES_DIR / f"{stem}_{counter}{suffix}"
        counter += 1

    file_storage.save(str(target))
    return {
        "name": target.name,
        "size_bytes": target.stat().st_size,
        "url": f"/media/files/{target.name}",
    }


def list_project_files() -> list[dict]:
    files = []
    for path in sorted(FILES_DIR.iterdir()):
        if path.is_file():
            files.append(
                {
                    "name": path.name,
                    "size_bytes": path.stat().st_size,
                    "url": f"/media/files/{path.name}",
                }
            )
    return files
