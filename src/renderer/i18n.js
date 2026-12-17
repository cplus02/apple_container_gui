// 多語系：i18next（UMD 版在 src/assets/i18next，和 Font Awesome 一樣不放 node_modules）。
// key 直接用繁中原文，所以繁中不需要字典，缺英文字串時自動退回繁中。
// 字串裡的變數寫成 {{name}}、由第二個參數傳入；英文複數用 count 觸發，字典寫成「原文_one」「原文_other」。
// 英文字典在 locales/：en.html.js 對應 index.html 的 data-i18n，en.app1~3.js 對應 app.js 各段。npm run check:i18n 會檢查缺字。
i18next.use(window.i18nextBrowserLanguageDetector).init({
  fallbackLng: 'zh',
  supportedLngs: ['zh', 'en'],
  load: 'languageOnly', // en-TW、zh-Hant-TW 都當成 en / zh
  keySeparator: false, // key 裡的「.」不是階層
  nsSeparator: false, // key 裡的「:」不是命名空間
  returnNull: false,
  returnEmptyString: false,
  initImmediate: false,
  initAsync: false, // 字典內嵌，init 同步完成，app.js 才能直接用
  interpolation: { escapeValue: false }, // 組 HTML 時自行用 esc()；丟給 textContent 的值不能被轉義
  detection: { order: ['localStorage', 'navigator'], lookupLocalStorage: 'i18nextLng', caches: ['localStorage'] }, // 先用上次選的語言，否則跟隨系統
  resources: { en: { translation: Object.assign({}, window.I18N_EN_HTML, window.I18N_EN_APP1, window.I18N_EN_APP2, window.I18N_EN_APP3) } },
});
const $t = (key, options) => i18next.t(key, options);
// 目前語言：'zh'（繁中）或 'en'（英文）
const lang = () => (/^en/i.test(i18next.language) ? 'en' : 'zh');
// 日期格式用的 locale
const dateLocale = () => (lang() === 'en' ? 'en-US' : 'zh-TW');
// 把靜態節點上的 data-i18n（內文）、data-i18n-html（含標籤的內文）、data-i18n-title／-placeholder／-aria-label 套用成目前語言
function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    if (el.id === 'termTitle' && document.getElementById('termWrap').classList.contains('show')) return; // 終端抽屜顯示中，標題是執行中指令的名稱，不覆蓋
    el.textContent = $t(el.getAttribute('data-i18n'));
  });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = $t(el.getAttribute('data-i18n-html')); });
  for (const a of ['title', 'placeholder', 'aria-label']) {
    root.querySelectorAll('[data-i18n-' + a + ']').forEach((el) => el.setAttribute(a, $t(el.getAttribute('data-i18n-' + a))));
  }
  document.documentElement.lang = lang() === 'en' ? 'en' : 'zh-Hant';
}
