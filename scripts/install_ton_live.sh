#!/data/data/com.termux/files/usr/bin/bash
set -e
cd ~/debo-fix
mkdir -p _backups logs scripts
cp -p server.js "_backups/server.js.live_$(date +%Y%m%d_%H%M%S)"

node - << 'NODE'
const fs = require("fs");
const p = "/data/data/com.termux/files/home/debo-fix/server.js";
let code = fs.readFileSync(p, "utf8");

code = code.replace(/<script id="debo-ton-wallet-panel">[\s\S]*?<\/script>/gi, "");
code = code.replace(/<script id="debo-wallet-no-bot-redirect">[\s\S]*?<\/script>/gi, "");

const block = `<script id="debo-wallet-no-bot-redirect">
(function () {
  if (window.__deboTonGuardLoaded) return;
  window.__deboTonGuardLoaded = true;

  var TON_RE = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;
  var blockExt = false;

  if (window.Telegram && window.Telegram.WebApp) {
    var rawOpenLink = window.Telegram.WebApp.openLink;
    var rawOpenTg = window.Telegram.WebApp.openTelegramLink;

    window.Telegram.WebApp.openLink = function (url, opts) {
      if (blockExt && /t\.me|Debo66bot/i.test(String(url || ""))) return;
      if (typeof rawOpenLink === "function") return rawOpenLink.call(this, url, opts);
    };

    window.Telegram.WebApp.openTelegramLink = function (url) {
      if (blockExt) return;
      if (typeof rawOpenTg === "function") return rawOpenTg.call(this, url);
    };
  }

  function uid() {
    try {
      var u = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (u && u.id) return String(u.id);
    } catch (_) {}
    return String((window.state && window.state.userId) || localStorage.getItem("debo_user_id") || "1001");
  }

  function showTonBox() {
    var old = document.getElementById("debo-ton-modal");
    if (old) old.remove();

    var wrap = document.createElement("div");
    wrap.id = "debo-ton-modal";
    wrap.style.cssText = "position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;padding:16px;direction:rtl;";

    var box = document.createElement("div");
    box.style.cssText = "width:100%;max-width:420px;background:#171510;border:1px solid #eab308;border-radius:16px;padding:18px;color:#fff;box-sizing:border-box;";

    var title = document.createElement("div");
    title.textContent = "ربط محفظة TON الفعلية";
    title.style.cssText = "font-size:17px;font-weight:700;color:#facc15;margin-bottom:8px;";

    var savedAddr = localStorage.getItem("debo_ton_addr") || "";
    var info = document.createElement("div");
    info.textContent = savedAddr ? ("العنوان المربوط: " + savedAddr) : "أدخل عنوان TON الصحيح لحفظه على حسابك";
    info.style.cssText = "font-size:12px;color:#d6d3d1;margin-bottom:12px;word-break:break-all;";

    var input = document.createElement("input");
    input.type = "text";
    input.value = savedAddr;
    input.placeholder = "EQ... أو UQ...";
    input.style.cssText = "width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #524623;background:#0d0c09;color:#fff;font-size:13px;margin-bottom:12px;";

    var actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;";

    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.textContent = "حفظ وربط TON";
    saveBtn.style.cssText = "flex:1;padding:11px;border:none;border-radius:10px;background:#eab308;color:#111;font-weight:700;cursor:pointer;";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "إغلاق";
    closeBtn.style.cssText = "padding:11px 14px;border:1px solid #57534e;border-radius:10px;background:transparent;color:#e7e5e4;cursor:pointer;";

    var msg = document.createElement("div");
    msg.style.cssText = "margin-top:10px;font-size:12px;color:#facc15;";

    saveBtn.addEventListener("click", async function () {
      var addr = (input.value || "").trim();
      if (!TON_RE.test(addr)) {
        msg.textContent = "عنوان TON غير صالح. تأكد أن العنوان يبدأ بـ EQ أو UQ.";
        return;
      }
      msg.textContent = "جاري حفظ العنوان...";
      try {
        var res = await fetch("/api/wallet/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: uid(), walletAddress: addr, walletType: "TON" })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.ok) {
          msg.textContent = data.message || "تعذر حفظ الربط في السيرفر";
          return;
        }
        var finalAddr = data.walletAddress || addr;
        localStorage.setItem("debo_ton_addr", finalAddr);
        if (window.state) window.state.walletAddress = finalAddr;
        info.textContent = "العنوان المربوط: " + finalAddr;
        msg.textContent = "تم ربط محفظة TON وحفظها بنجاح.";
      } catch (e) {
        msg.textContent = "خطأ في الاتصال بالسيرفر.";
      }
    });

    closeBtn.addEventListener("click", function () {
      wrap.remove();
    });

    actions.appendChild(saveBtn);
    actions.appendChild(closeBtn);
    box.appendChild(title);
    box.appendChild(info);
    box.appendChild(input);
    box.appendChild(actions);
    box.appendChild(msg);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
  }

  document.addEventListener("click", function (e) {
    var target = e.target.closest("button, a, [role='button'], div");
    if (!target) return;
    var text = (target.textContent || "").trim();
    if (/ربط\s*محفظة|محفظة\s*تيليجرام|Connect\s*Wallet|TON\s*Wallet/i.test(text)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      blockExt = true;
      setTimeout(function () { blockExt = false; }, 1500);
      showTonBox();
    }
  }, true);
})();
</script>`;

if (code.includes("</body>")) {
  code = code.replace("</body>", block + "\n</body>");
} else {
  code += "\n" + block;
}

fs.writeFileSync(p, code, "utf8");
NODE

node --check server.js
pkill -f "node /data/data/com.termux/files/home/debo-fix/server.js" 2>/dev/null || true
sleep 1
nohup node ~/debo-fix/server.js > ~/debo-fix/logs/server.log 2>&1 &
sleep 2
curl -s -o /dev/null -w "Local HTTP: %{http_code}\n" http://localhost:3000/
