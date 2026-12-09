# Apple Container 管理工具

用 Electron 做的桌面 App，把 Apple Container（`container` 指令）的功能做成圖形介面。

## 功能（對應 9 大類指令）

| 分頁 | 涵蓋指令 |
|------|----------|
| 容器 | run / create / start / stop / kill / delete / list / logs / exec / inspect / stats / prune / clean / commit / copy / export |
| 映像 | image list / pull / push / delete / prune / tag / save / load / inspect |
| 儲存空間 | volume create / delete / list / inspect / prune |
| 網路 | network create / delete / list / inspect / prune |
| 虛擬機 | machine create / delete / inspect / list / logs / run / set / set-default / stop |
| 倉庫登入 | registry login / logout / list |
| 建置 | build（完整參數）/ builder start / status / stop / delete |
| 叢集 | cluster create / delete / list / write-config（實驗功能） |
| 系統 | system status / df / logs / start / stop / property / dns / kernel / version |

長指令（日誌追蹤、進入容器、建置、下載映像等）會開下方終端即時顯示輸出，可互動輸入。

## 介面設計

- macOS 原生外觀：標題列融入內容、側欄毛玻璃，淺色／深色自動跟隨系統
- 容器頁：概覽數字卡（執行中、CPU、記憶體、通訊埠）＋清單，每列顯示狀態燈、通訊埠（點擊複製）、即時資源用量；點整列開右側詳情面板
- 操作依狀態顯示（停止中才出現「啟動」）；次要操作收進「⋯」選單，表單分組、進階選項可收合
- 快捷鍵：⌘1–9 切換分頁、⌘F 搜尋、⌘R 重新整理、Esc 關閉面板／彈窗
- 終端抽屜可拖曳調整高度

## 啟動檢查

App 啟動時會檢查：

1. 有沒有裝 `container` 指令 → 沒裝會跳全版提示，可一鍵 `brew install container`、複製指令、開官方文件、重新檢查
2. 服務有沒有在跑 → 沒跑會提示一鍵 `container system start`

## 需求

- Apple 晶片 Mac，macOS 26 以上
- Node.js（只開發用）

## 開發

```sh
npm install
npm start
```

## 打包

```sh
npm run dist
```

會在 `dist/` 產出 dmg / zip。

## 架構

- `electron/main.js`：視窗、IPC、執行 `container` 指令（單次 + 串流）、環境檢查、檔案對話框
- `electron/preload.js`：前端橋接（`window.api`），前端不能直接碰系統
- `src/renderer/`：純 HTML/CSS/JS 前端，無打包步驟
- 圖示用 Font Awesome（離線字型在 `src/assets/fontawesome/`，來源：`@fortawesome/fontawesome-free`）
- GUI 下 PATH 會先補 `/opt/homebrew/bin`，確保找得到 `container` 和 `brew`
