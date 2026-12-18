# Apple Container 管理工具

用 Electron 做的桌面 App，把 Apple Container（`container` 指令）的功能做成圖形介面。介面有繁體中文與英文，可在「選項」切換。

## 下載

到 **[Releases 頁面](https://github.com/cplus02/apple_container_gui/releases/latest)** 下載最新版：

- `Apple-Container-GUI-x.y.z-arm64.dmg`：安裝映像檔（建議），開啟後把 App 拖進「應用程式」
- `Apple-Container-GUI-x.y.z-arm64-mac.zip`：免安裝壓縮檔

> 目前的版本**沒有簽名**：第一次開啟請在 App 上按右鍵 → 「打開」，才能繞過 macOS 的安全檢查。
> 需要 Apple 晶片 Mac、macOS 26 以上，並已安裝 [Apple Container](https://github.com/apple/container)（沒裝的話 App 會引導安裝）。

## 畫面預覽

![容器總覽（淺色）](docs/screenshots/containers-light.png)

| 容器詳情（深色） | 系統與儲存用量（深色） |
|---|---|
| ![容器詳情](docs/screenshots/container-inspector-dark.png) | ![系統](docs/screenshots/system-dark.png) |

| 映像清單（淺色） | 新增執行容器（淺色） |
|---|---|
| ![映像](docs/screenshots/images-light.png) | ![新增執行](docs/screenshots/run-form-light.png) |

| 選項（淺色） |
|---|
| ![選項分頁：登入時自動開啟 App、語言、登入時自動啟動 Apple Container 服務與容器](docs/screenshots/options-light.png) |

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
| 選項 | 登入時自動開啟 App、登入時自動啟動服務與指定的容器（system start / start）、介面語言 |

長指令（日誌追蹤、進入容器、建置、下載映像等）會開下方終端即時顯示輸出，可互動輸入。

## 介面設計

- macOS 原生外觀：標題列融入內容、側欄毛玻璃，淺色／深色自動跟隨系統
- 容器頁：概覽數字卡（執行中、CPU、記憶體、通訊埠）＋清單，每列顯示狀態燈、通訊埠（點擊複製）、即時資源用量；點整列開右側詳情面板
- 操作依狀態顯示（停止中才出現「啟動」）；次要操作收進「⋯」選單，表單分組、進階選項可收合
- 快捷鍵：⌘1–9 切換分頁、⌘, 選項、⌘F 搜尋、⌘R 重新整理、Esc 關閉面板／彈窗
- 終端抽屜可拖曳調整高度
- 「選項」分頁：登入時自動開啟 App、登入時自動啟動 Apple Container 服務、登入時自動啟動的容器（在容器的「⋯」選單或詳情面板加入名單，App 啟動時依序啟動）
- 介面語言：繁體中文／英文，在「選項」切換，立即生效；預設跟隨系統（中文系統用繁中，其他用英文）

## 啟動檢查

App 啟動時會檢查：

1. 有沒有裝 `container` 指令 → 沒裝會跳全版提示，可一鍵 `brew install container`、複製指令、開官方文件、重新檢查
2. 服務有沒有在跑 → 沒跑會先等一下（登入時 Homebrew 的服務可能正在啟動），還是沒跑才提示一鍵 `container system start`；在「選項」開啟「登入時自動啟動服務」就會自動執行

「登入時自動開啟 App」需要 macOS 允許 App 加入登入項目。App **沒有簽名**：macOS 27.3 實測可以由開關直接加入（系統會顯示「會在你登入時自動打開」的通知）；若系統拒絕，開關會引導到系統設定的「登入時打開」手動加入。另外兩個自動啟動只在 App 啟動時生效。

## 需求

- Apple 晶片 Mac，macOS 26 以上
- Node.js（只開發用）

## 開發

```sh
npm install
npm start
```

改到介面文字後執行 `npm run check:i18n`：檢查每個字串都有英文譯文、各份字典沒有互相矛盾。

## 打包

```sh
npm run dist
```

會在 `dist/` 產出 dmg / zip。

## 架構

- `electron/main.js`：視窗、IPC、執行 `container` 指令（單次 + 串流）、環境檢查、檔案對話框、登入項目、介面語言
- `electron/menu.js`：應用程式選單（「設定…」⌘,），標籤跟著介面語言走
- `electron/preload.js`：前端橋接（`window.api`），前端不能直接碰系統
- `src/renderer/`：純 HTML/CSS/JS 前端，無打包步驟
- 圖示用 Font Awesome（離線字型在 `src/assets/fontawesome/`，來源：`@fortawesome/fontawesome-free`）
- 多語系用 i18next（離線 UMD 版在 `src/assets/i18next/`，來源：npm `i18next`、`i18next-browser-languagedetector`）：字串直接以繁中原文當 key，英文字典在 `src/renderer/locales/`
- GUI 下 PATH 會先補 `/opt/homebrew/bin`，確保找得到 `container` 和 `brew`

## 作者與授權

- 作者：[cplus02](https://github.com/cplus02)
- 原始碼：<https://github.com/cplus02/apple_container_gui>，問題與建議請到 [Issues](https://github.com/cplus02/apple_container_gui/issues)
- 授權：[MIT License](LICENSE)
- 第三方元件：Electron（MIT）、Font Awesome Free（圖示 CC BY 4.0／字型 SIL OFL 1.1／程式碼 MIT，授權文字在 `src/assets/fontawesome/LICENSE.txt`）、i18next（MIT，授權文字在 `src/assets/i18next/LICENSE.txt`）
- 本工具為個人開發的第三方介面，與 Apple Inc. 無關
