#!/data/data/com.termux/files/usr/bin/bash
set -e
cd ~/debo-fix
mkdir -p _backups logs scripts
cp -p server.js "_backups/server.js.ton_$(date +%Y%m%d_%H%M%S)"

node - << 'NODE'
const fs = require("fs");
const p = "/data/data/com.termux/files/home/debo-fix/server.js";
let code = fs.readFileSync(p, "utf8");

// 1. إضافة دالة تحقق حقيقية لعناوين TON ومسارات /api/wallet/link و /api/wallet/unlink إن لم تكن موجودة
if (!code.includes("/api/wallet/link")) {
  const walletRoutes = `
function isValidTonAddress(addr) {
  if (typeof addr !== "string") return false;
  const s = addr.trim();
  const friendly = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(s);
  const raw = /^-?[0-9]+:[0-9a-fA-F]{64}$/.test(s);
  return friendly || raw;
}

app.post("/api/wallet/link", (req, res) => {
  try {
    const body = req.body || {};
    const addr = String(body.walletAddress || body.address || "").trim();
    if (!isValidTonAddress(addr)) {
      return res.status(400).json({ ok: false, error: "INVALID_TON_ADDRESS", message: "عنوان محفظة TON غير صالح" });
    }
    const memberId = String(body.userId || body.id || body.memberId || "guest").trim();
    const db = readStore();
    db.members = db.members || {};
    const rec = ensureMemberRecord(db.members, memberId);
    rec.walletAddress = addr;
    rec.walletType = "TON";
    rec.walletLinkedAt = new Date().toISOString();
    writeStore(db);
    return res.json({
      ok: true,
      walletAddress: rec.walletAddress,
      walletPublicKey: rec.walletAddress,
      walletName: "TON Wallet",
      walletType: "TON"
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: "WALLET_LINK_FAILED" });
  }
});

app.post("/api/wallet/unlink", (req, res) => {
  try {
    const body = req.body || {};
    const memberId = String(body.userId || body.id || body.memberId || "guest").trim();
    const db = readStore();
    db.members = db.members || {};
    if (db.members[memberId]) {
      db.members[memberId].walletAddress = "";
      db.members[memberId].walletType = "";
      writeStore(db);
    }
    return res.json({ ok: true, walletAddress: "" });
  } catch (e) {
    return res.status(500).json({ ok: false, error: "WALLET_UNLINK_FAILED" });
  }
});
`;
  if (code.includes("app.listen(")) {
    code = code.replace(/app\.listen\(/, walletRoutes + "\napp.listen(");
  } else {
    code += "\n" + walletRoutes;
  }
}

// 2. حقن دالة ربط/فصل TON حقيقية في واجهة التطبيق المصغر (تعمل مع أي زر ربط أو إدخال عنوان TON)
const tonClientHelper = `
<script id="debo-ton-real-link">
(function () {
  const TON_REGEX = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;
  function currentUserId() {
    try {
      const tgUser = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (tgUser && tgUser.id) return String(tgUser.id);
    } catch (_) {}
    if (window.state && window.state.userId) return String(window.state.userId);
    const p = new URLSearchParams(location.search);
    return p.get("userId") || p.get("id") || "guest";
  }
  async function linkTonAddress(rawAddr) {
    const addr = String(rawAddr || "").trim();
    if (!TON_REGEX.test(addr)) {
      if (typeof showToast === "function") showToast("أدخل عنوان TON صحيحاً (يبدأ بـ EQ أو UQ)");
      return false;
    }
    const res = await fetch("/api/wallet/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: currentUserId(), walletAddress: addr, walletType: "TON" })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if (typeof showToast === "function") showToast(data.message || "تعذر ربط محفظة TON");
      return false;
    }
    if (window.state) {
      window.state.walletAddress = data.walletAddress;
      window.state.walletName = "TON Wallet";
      window.state.walletType = "TON";
    }
    if (typeof renderWalletState === "function") renderWalletState();
    if (typeof renderStats === "function") renderStats();
    if (typeof showToast === "function") showToast("تم ربط محفظة TON بنجاح");
    return true;
  }
  window.linkTonAddress = linkTonAddress;
})();
</script>
`;

if (!code.includes('id="debo-ton-real-link"')) {
  if (code.includes("</body>")) {
    code = code.replace("</body>", tonClientHelper + "\n</body>");
  } else {
    code += "\n" + tonClientHelper;
  }
}

fs.writeFileSync(p, code, "utf8");
console.log("TON real link & backend routes applied to server.js");
NODE

pkill -f "node /data/data/com.termux/files/home/debo-fix/server.js" 2>/dev/null || true
sleep 1
nohup node ~/debo-fix/server.js > ~/debo-fix/logs/server.log 2>&1 &
sleep 2
curl -s -o /dev/null -w "Local HTTP: %{http_code}\n" http://localhost:3000/
