// 檢查 i18n 字典（npm run check:i18n）：
// 1. app.js 的 $t('…') 與 index.html 的 data-i18n 用到的每個 key 都要有英文（或其複數／context 變體）
// 2. 英文字典的值不可殘留中文；各份字典重複的 key 英文必須一致
// 3. 字典裡沒被用到的 key 列為警告（資料表裡以變數傳入 $t() 的字串，只要在 app.js 以字面出現就算有用到）
// 4. 同一份字典裡不可有重複的 key（後者會悄悄蓋掉前者）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const R = path.join(ROOT, 'src', 'renderer');
const read = (f) => fs.readFileSync(f, 'utf8');
// 語言名稱用當地文字（endonym），英文介面也顯示「繁體中文」
const ALLOW_HAN = new Set(['繁體中文']);
const dicts = {}, dups = [];
const unescapeJs = (s) => s.replace(/\\(['"\\n])/g, (_m, c) => (c === 'n' ? '\n' : c));
for (const f of fs.readdirSync(path.join(R, 'locales')).filter((x) => /^en\..*\.js$/.test(x)).sort()) {
  const src = read(path.join(R, 'locales', f));
  const w = {};
  vm.runInNewContext(src, { window: w });
  Object.assign(dicts, { [f]: w[Object.keys(w)[0]] });
  const seen = new Set(); // 同一份字典重複的 key 會被後者蓋掉，物件載入後看不出來，要從原始碼抓
  for (const m of src.matchAll(/^\s*(['"])((?:\\.|(?!\1)[^\\\n])*)\1\s*:/gm)) { const k = unescapeJs(m[2]); if (seen.has(k)) dups.push(`${f} 重複的 key：${JSON.stringify(k)}`); seen.add(k); }
}
const decodeHtml = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const app = read(path.join(R, 'app.js'));
const html = read(path.join(R, 'index.html'));
const refs = new Set();
for (const m of app.matchAll(/\$t\(\s*(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g)) refs.add(unescapeJs(m[2]));
for (const m of html.matchAll(/data-i18n(?:-(?:html|title|placeholder|aria-label))?="([^"]*)"/g)) refs.add(decodeHtml(m[1]));

const all = Object.assign({}, ...Object.values(dicts));
const keys = Object.keys(all);
const errors = [], warnings = [];
for (const d of dups) errors.push(d);
for (const k of refs) {
  if (all[k] === undefined && !keys.some((d) => d.startsWith(k + '_'))) errors.push(`缺英文：${JSON.stringify(k)}`);
}
for (const k of keys) {
  if (/\p{Script=Han}/u.test(all[k]) && !ALLOW_HAN.has(k)) errors.push(`英文值含中文：${JSON.stringify(k)} → ${JSON.stringify(all[k])}`);
  const vals = Object.entries(dicts).filter(([, d]) => k in d);
  if (vals.length > 1 && vals.some(([, d]) => d[k] !== vals[0][1][k])) errors.push(`各份字典不一致：${JSON.stringify(k)} → ${vals.map(([f, d]) => f + '=' + JSON.stringify(d[k])).join(' / ')}`);
  if (!refs.has(k) && ![...refs].some((r) => k.startsWith(r + '_')) && !app.includes("'" + k.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'")) warnings.push(`沒有用到的 key：${JSON.stringify(k)}`);
}
for (const w of warnings) console.warn('warn  ' + w);
for (const e of errors) console.error('error ' + e);
console.log(`i18n：${Object.keys(dicts).length} 份字典、${refs.size} 個 key、${keys.length} 筆英文、${errors.length} 個錯誤、${warnings.length} 個警告`);
process.exit(errors.length ? 1 : 0);
