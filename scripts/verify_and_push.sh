#!/data/data/com.termux/files/usr/bin/bash
set -e
cd ~/debo-fix

node - << 'NODE'
const fs = require("fs");
const html = fs.readFileSync("/data/data/com.termux/files/home/debo-fix/server.js", "utf8");
const scripts = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)];
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;

console.log("Inline scripts count:", scripts.length);
scripts.forEach((m, idx) => {
  try {
    new AsyncFn(m[1]);
    console.log(`Script #${idx + 1}: OK`);
  } catch (e) {
    console.log(`Script #${idx + 1}: ERROR -> ${e.message}`);
  }
});

const definedFns = [...html.matchAll(/(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/g)].map(x => x[1]);
const calledFns = [...html.matchAll(/\b([a-zA-Z_$][A-Za-z0-9_$]*)\s*\(/g)].map(x => x[1]);
const builtins = new Set(["if","for","while","switch","catch","function","async","await","return","new","typeof","try","String","Number","Boolean","Array","Object","JSON","Math","Date","Promise","console","fetch","setTimeout","setInterval","clearInterval","parseInt","parseFloat","isNaN"]);
const uniqueCalls = [...new Set(calledFns)].filter(fn => !builtins.has(fn) && !definedFns.includes(fn));

console.log("Defined functions:", definedFns.join(", ") || "none");
console.log("Unverified function calls (check if built-in/external/SDK):", uniqueCalls.slice(0, 35).join(", "));
NODE

git status -s
