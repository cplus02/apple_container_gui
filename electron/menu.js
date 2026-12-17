// 應用程式選單：取代 Electron 預設選單（預設選單只有英文、含 Reload／Developer Tools，也沒有「設定…」）。標籤跟著 App 語言走。
const { app, Menu } = require('electron');

const REPO_URL = 'https://github.com/cplus02/apple_container_gui';
const L = {
  zh: {
    about: '關於 {app}', settings: '設定…', services: '服務', hide: '隱藏 {app}', hideOthers: '隱藏其他', showAll: '顯示全部', quit: '結束 {app}',
    file: '檔案', close: '關閉視窗',
    edit: '編輯', undo: '還原', redo: '重做', cut: '剪下', copy: '拷貝', paste: '貼上', pasteMatch: '貼上並符合樣式', delete: '刪除', selectAll: '全選',
    view: '顯示方式', reload: '重新載入', devtools: '切換開發者工具', actualSize: '實際大小', zoomIn: '放大', zoomOut: '縮小', fullscreen: '切換全螢幕',
    window: '視窗', minimize: '縮到最小', zoom: '縮放', front: '將此程式的視窗移到最前',
    help: '輔助說明', issues: '回報問題', source: '原始碼',
  },
  en: {
    about: 'About {app}', settings: 'Settings…', services: 'Services', hide: 'Hide {app}', hideOthers: 'Hide Others', showAll: 'Show All', quit: 'Quit {app}',
    file: 'File', close: 'Close Window',
    edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', pasteMatch: 'Paste and Match Style', delete: 'Delete', selectAll: 'Select All',
    view: 'View', reload: 'Reload', devtools: 'Toggle Developer Tools', actualSize: 'Actual Size', zoomIn: 'Zoom In', zoomOut: 'Zoom Out', fullscreen: 'Toggle Full Screen',
    window: 'Window', minimize: 'Minimize', zoom: 'Zoom', front: 'Bring All to Front',
    help: 'Help', issues: 'Report an Issue', source: 'Source Code',
  },
};
const normalize = (l) => (L[l] ? l : 'zh');

// lang: 'zh' | 'en'；onSettings：按「設定…」時的回呼
function buildMenu(lang, onSettings) {
  const T = (k) => L[normalize(lang)][k].replace('{app}', app.name);
  const sep = { type: 'separator' };
  const dev = !app.isPackaged; // 重新載入與開發者工具只留給開發模式；打包後 ⌘R 交給分頁的「重新整理」
  return Menu.buildFromTemplate([
    {
      label: app.name, submenu: [
        { role: 'about', label: T('about') },
        { id: 'settings', label: T('settings'), accelerator: 'CmdOrCtrl+,', click: onSettings },
        sep,
        { role: 'services', label: T('services') },
        sep,
        { role: 'hide', label: T('hide') }, { role: 'hideothers', label: T('hideOthers') }, { role: 'unhide', label: T('showAll') },
        sep,
        { role: 'quit', label: T('quit') },
      ]
    },
    { label: T('file'), submenu: [{ role: 'close', label: T('close') }] },
    {
      label: T('edit'), submenu: [
        { role: 'undo', label: T('undo') }, { role: 'redo', label: T('redo') }, sep,
        { role: 'cut', label: T('cut') }, { role: 'copy', label: T('copy') }, { role: 'paste', label: T('paste') }, { role: 'pasteAndMatchStyle', label: T('pasteMatch') },
        { role: 'delete', label: T('delete') }, { role: 'selectAll', label: T('selectAll') },
      ]
    },
    {
      label: T('view'), submenu: [
        ...(dev ? [{ role: 'reload', label: T('reload') }, { role: 'toggleDevTools', label: T('devtools') }, sep] : []),
        { role: 'resetZoom', label: T('actualSize') }, { role: 'zoomIn', label: T('zoomIn') }, { role: 'zoomOut', label: T('zoomOut') }, sep,
        { role: 'togglefullscreen', label: T('fullscreen') },
      ]
    },
    { label: T('window'), role: 'window', submenu: [{ role: 'minimize', label: T('minimize') }, { role: 'zoom', label: T('zoom') }, sep, { role: 'front', label: T('front') }] },
    {
      label: T('help'), role: 'help', submenu: [
        { label: T('source'), click: () => require('electron').shell.openExternal(REPO_URL) },
        { label: T('issues'), click: () => require('electron').shell.openExternal(REPO_URL + '/issues') },
      ]
    },
  ]);
}

module.exports = { buildMenu, normalize };
