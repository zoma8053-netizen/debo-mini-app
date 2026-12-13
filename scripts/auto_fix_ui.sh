#!/data/data/com.termux/files/usr/bin/bash
set -e
cd ~/debo-fix
mkdir -p _backups logs scripts
cp -p server.js "_backups/server.js.autofix_$(date +%Y%m%d_%H%M%S)"

node - << 'NODE'
const fs = require("fs");
const path = require("path");

const serverPath = "/data/data/com.termux/files/home/debo-fix/server.js";
let content = fs.readFileSync(serverPath, "utf8");
const original = content;

// 1. إصلاح أي `} ) {` أو `}) {` بعد قوس إغلاق بلوك catch أو دالة
content = content.replace(/(\}\s*catch\s*\([^)]*\)\s*\{[\s\S]*?\n\s*\})\s*\)\s*\{/g, "$1 {");

// 2. التأكد من وجود async أمام دوال أو مستمعات تستخدم await بداخلها مباشرة
const scriptRegex = /(<script(?![^>]*src=)[^>]*>)([\s\S]*?)(<\/script>)/gi;
let scriptIndex = 0;

content = content.replace(scriptRegex, (full, openTag, body, closeTag) => {
  scriptIndex++;
  let fixedBody = body;

  // تحويل مستمع حدث يستخدم await دون async
  fixedBody = fixedBody.replace(
    /addEventListener\(\s*(['"][^'"]+['"])\s*,\s*\(\s*([^)]*)\s*\)\s*=>\s*\{([\s\S]*?\bawait\b[\s\S]*?)\}\s*\)/g,
    (m, ev, args, inner) => `addEventListener(${ev}, async (${args}) => {${inner}})`
  );

  // تحويل دالة عادية تستخدم await دون async
  fixedBody = fixedBody.replace(
    /(^|\n)([ \t]*)function\s+([A-Za-z0-9_$]+)\s*\(([^)]*)\)\s*\{([\s\S]*?\bawait\b[\s\S]*?)\n\2\}/g,
    (m, lead, indent, fnName, args, inner) => `${lead}${indent}async function ${fnName}(${args}) {${inner}\n${indent}}`
  );

  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  try {
    new AsyncFn(fixedBody);
    console.log(`Script #${scriptIndex}: Syntax OK`);
  } catch (err) {
    console.log(`Script #${scriptIndex}: STILL HAS ERROR -> ${err.message}`);
  }

  return `${openTag}${fixedBody}${closeTag}`;
});

// 3. فحص وجود الدوال والمعرفات الأساسية المرتبطة بالأزرار والعداد
const requiredTokens = [
  "syncWithServer",
  "renderStats",
  "mineCore",
  "claimBtn",
  "switchTab"
];
const missing = requiredTokens.filter(tok => !content.includes(tok));
console.log("Missing core tokens in server.js:", missing.length ? missing.join(", ") : "None");

if (content !== original) {
  fs.writeFileSync(serverPath, content, "utf8");
  console.log("server.js updated automatically.");
} else {
  console.log("No additional automatic text replacements needed in server.js.");
}

// 4. فحص Dockerfile و package.json لمعرفة أمر التشغيل الفعلي على Railway
for (const f of ["Dockerfile", "package.json", "railway.json", "railway.toml"]) {
  const fp = path.join("/data/data/com.termux/files/home/debo-fix", f);
  if (fs.existsSync(fp)) {
    console.log(`\n--- ${f} ---`);
    console.log(fs.readFileSync(fp, "utf8").slice(0, 600));
  }
}
NODE

pkill -f "node /data/data/com.termux/files/home/debo-fix/server.js" 2>/dev/null || true
sleep 1
nohup node ~/debo-fix/server.js > ~/debo-fix/logs/server.log 2>&1 &
sleep 1
ps aux | grep "[n]ode" || true
curl -s -o /dev/null -w "Local HTTP: %{http_code}\n" http://localhost:3000/ || true
