const { contextBridge, ipcRenderer } = require('electron');

// 前端唯一能用的橋接 API：跑指令、串流輸出、對話框、開連結、登入項目、服務就緒、介面語言
contextBridge.exposeInMainWorld('api', {
  checkEnv: () => ipcRenderer.invoke('env:check'),
  exec: (cmd, args, opts) => ipcRenderer.invoke('cli:exec', cmd, args, opts),
  execJson: (cmd, args, opts) => ipcRenderer.invoke('cli:execJson', cmd, args, opts),
  spawn: (cmd, args, opts) => ipcRenderer.invoke('cli:spawn', cmd, args, opts),
  write: (id, data) => ipcRenderer.invoke('cli:write', { id, data }),
  kill: (id, signal) => ipcRenderer.invoke('cli:kill', { id, signal }),
  onData: (cb) => {
    const fn = (_e, msg) => cb(msg);
    ipcRenderer.on('cli:data', fn);
    return () => ipcRenderer.removeListener('cli:data', fn);
  },
  onExit: (cb) => {
    const fn = (_e, msg) => cb(msg);
    ipcRenderer.on('cli:exit', fn);
    return () => ipcRenderer.removeListener('cli:exit', fn);
  },
  pickDir: () => ipcRenderer.invoke('dialog:pickDir'),
  pickFile: (filters) => ipcRenderer.invoke('dialog:pickFile', filters),
  saveFile: (defaultName) => ipcRenderer.invoke('dialog:saveFile', defaultName),
  appInfo: () => ipcRenderer.invoke('app:info'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openUrl: (url) => ipcRenderer.invoke('shell:open', url),
  loginGet: () => ipcRenderer.invoke('login:get'),
  loginSet: (on) => ipcRenderer.invoke('login:set', on),
  openLoginSettings: () => ipcRenderer.invoke('sys:openLoginItems'),
  serviceRunning: () => ipcRenderer.invoke('env:service'),
  setLang: (lang) => ipcRenderer.invoke('app:setLang', lang),
  onMenuSettings: (cb) => {
    const fn = () => cb();
    ipcRenderer.on('menu:settings', fn);
    return () => ipcRenderer.removeListener('menu:settings', fn);
  },
});
