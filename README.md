<div align="center">

<img src="docs/brand-icon.png" alt="wxread-auto brand icon" width="96" height="96" />

# wxread-auto v2.1

**微信读书刷时长助你成为霸榜“大佬” —— 微信读书自动阅读、700 万字控速推进、手机阅读自动检测与多书自动排程全栈平台（桌面 Web + 移动 Web + Flutter Android 原生 App）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10+-3776AB.svg)](backend/requirements.txt)
[![Node 20 VM](https://img.shields.io/badge/WRPA-Node%2020%20VM-339933.svg)](wrpa_sidecar/server.js)
[![Flutter Android](https://img.shields.io/badge/Android-Flutter%20v2.1%20APK-02569B.svg)](mobile_app/)
[![Docker Ready](https://img.shields.io/badge/Docker-Compose%20Ready-2496ED.svg)](docker-compose.yml)

**一次部署 · 三端互通 · 独立品牌图标 · 一键三步自动授权 · 700 万字精准控速 · 手机阅读自动暂停 · 24h 自动排程 · 宣纸浅色 / 曜石深色双主题**

[v2.1 全栈体验升级](#v21-全栈体验与交互升级) | [核心引擎能力](#核心引擎能力) | [界面预览](#双主题界面与核心功能预览) | [Flutter Android 原生 App](#flutter-android-原生伴侣客户端) | [Docker 部署](#docker-一键部署推荐) | [系统架构](#系统架构示意图) | [常见问题](#常见问题-faq)

</div>

---

**wxread-auto**（微信读书刷时长助你成为霸榜“大佬”）是一款面向服务器、VPS、NAS（群晖 / 威联通 / Unraid）与 Android 手机打造的**微信读书自动阅读与精细化排程平台**。内置 **Node 20 V8 VM 协议签名沙箱**、**SQLite WAL 持久连接池**、**HTTP/2 共享长连接客户端**与 **SSE 实时同步引擎**，部署后同时提供 **桌面端控制台（`:26881`）**、**手机端 Web（`:26880`）** 以及 **Flutter Android 原生 App（含系统级 `UsageStatsManager` 微信读书前台识别、一键三步自动授权、开机自启保活与「自动刷读」下拉快捷磁贴）**。

---

## v2.1 全栈体验与交互升级

1. **全新独立品牌视觉与冷启动页**
   - 原创设计「深邃靛蓝渐变 + 宣纸翻开书页 + 荧光青时间弧」矢量图标，完整覆盖 Android Adaptive Icon（圆/方自适应前景与背景）、多密度桌面图标、浅/深双主题原生冷启动 Splash 以及 Web Favicon / 侧栏品牌徽章。
2. **Android 端一键三步自动授权与开机自启保活**
   - 登录后自动弹出轻量「开启后台零冲突保护」引导卡，用户只需点击一次按钮、在系统原生弹窗依次点「允许」，即可顺滑完成 **状态栏提醒（Android 13+） -> 电池优化白名单 -> 直达本应用的微信读书前台识别授权**，授权完毕自动拉起后台守护服务。
   - 新增 `WeReadBootReceiver`（支持 `BOOT_COMPLETED` / `LOCKED_BOOT_COMPLETED` / `MY_PACKAGE_REPLACED`），手机重启或覆盖安装后自动恢复后台守护；系统下拉快捷磁贴升级为直观的 **「自动刷读」**（`运行中` / `已暂停`）。
3. **自然中文文案 + 高频一键便捷操作**
   - 全局淘汰晦涩技术词：顶部与首页「我在看书 / 静音 / 避让」全面升级为 **「暂停挂机」**，点击可自由选择 `暂停 30 分钟` / `暂停 1 小时` / `暂停 2 小时` / `一直暂停直到我恢复`，暂停态高亮为 **「已暂停 · 点击恢复」**，状态标签统一为 `手读暂停中`；底层遥测指标收入设置页折叠式 **「运行诊断（高级）」**。
   - 首页新增 **「一键续刷」** 快捷区（置顶展示最近/空闲计划，一键继续）；书架新增 **微信读书分组筛选栏**（含 Flutter App）与 **「直接开刷」**（免填弹窗、按默认稳妥配速即刻开刷）+ **「精细配置」** 双按钮。
   - 登录页支持勾选「记住管理密码，下次自动填充」。
4. **旗舰克制弹簧微动效**
   - Flutter 与 Web 双端同步接入平滑微动效：双环仪表盘弹性展开、页面/卡片轻量渐入、按钮按压回弹与触觉反馈（`HapticFeedback`）、骨架屏加载（`DashboardSkeleton`）与在线呼吸光点。

---

## 核心引擎能力

1. **字数感知控速与完结推进引擎**
   - 专为百万至 **700 万字超长篇网文**打造：自由设定 `0.3 ~ 50.0 万字/小时` 阅读速度，或直接输入「目标读完天数」双向实时反推所需速度，并按 `拟真精读 / 高效速读 / 极速推进` 自动分级提示。
   - **三层字数解析 + O(1) 前缀和**：自动拉取全书字数与章节字数，支持跨章平滑滚进（单次 30s 心跳最多跨 3 个内容章，自动跳过 0 字封面/目录页）。
   - **防回退进度同步与 100% 自动完结**：默认 `cloud_latest` 取手机云端与本地较新进度绝不倒退；抵达 100% 自动调用官方 `/web/book/markStatus` 标记已读完，并按设定执行「停刷 / 自动切下一本书 / 循环重读」。
2. **手机永远优先 · 跨书零冲突自动检测**
   - 彻底解决「你在手机上看书 A，后台同时刷书 B 导致时长重叠矛盾」的问题。
   - **双层四重防护**：Android 原生 `UsageStatsManager` 2 秒前台检测 + 服务端 3 信号跨书探测（全书架进度扫描 / 同书设备指纹 / 官方 Skill 增量核对）+ 全局「暂停挂机」定时暂停 + 固定免打扰时段（默认晚间 `19:00-23:59`）。
   - **长时手读和平等待**：手机连续看 3~5 小时也不报错中断，挂机进入 `手读暂停中` 状态，退出阅读并静默等待（默认 10 分钟）后自动继续剩余时长，且手机手读时长默认自动计入今日总目标。
3. **多书自动排程与 24 小时时间轴**
   - 3 大开箱作息预设：`空闲穿插 + 晚间免打扰（推荐）`、`睡眠专属时段`、`全天候见缝插针`。
   - 3 种多书分配策略：`按截止天数冲刺`、`按书籍权重比例`、`按优先级逐本刷完`，支持单书余量封顶与盈余自动重分配、20~45 分钟自然阅读时段与每日安全上限，每日凌晨 `00:05` 自动重算。
4. **工业级性能与可观测性**
   - SQLite WAL 持久化异步读写池、L1 内存 LRU + L2 SQLite 章节正文双层缓存、共享 `ClientRegistry` HTTP/2 长连接池、`/api/events` SSE 毫秒级推送（零闪烁局部 DOM 更新）、GZip 压缩、P95 运行诊断与一键在线热备份 `.db`。

---

## 双主题界面与核心功能预览

全站采用 **「宣纸墨韵」双主题设计**：浅色模式为宣纸暖白（`#F7F5F0`），深色模式为深邃曜石（`#0F1115`），支持零闪烁自动跟随系统或手动一键切换。

### 1. 桌面工作台：总览看板（宣纸浅色 & 曜石深色）
- 顶部集成「暂停挂机」时长下拉菜单、主题切换与实时同步状态；Hero 卡片采用**双环仪表盘**，下方新增**一键续刷**快捷条与**手机阅读自动检测**状态栏。

![电脑端总览看板 - 宣纸浅色](docs/preview-desktop-dashboard.png)

![电脑端总览看板 - 曜石深色](docs/preview-desktop-dashboard-dark.png)

### 2. 多书自动排程、24 小时时间轴与免打扰设置
- 一屏统览 3 大作息预设、24 小时可视化时间轴（允许挂机时段 / 免打扰时段 / 已排阅读时段 / 当前时刻红线）、今日阅读时段清单及全书预计读完日期（ETA）。

![电脑端多书自动排程与 24h 时间轴](docs/preview-desktop-smart.png)

### 3. 700 万字双向控速抽屉
- 书架支持一键「直接开刷」或点「精细配置」展开右侧抽屉：实时分析字数、滑动设定 `0.3~50.0 万字/小时` 或反推目标读完天数，并一键加入「自动排程」计划池。

![电脑端 700 万字双向控速任务抽屉](docs/preview-desktop-shelf-drawer.png)

### 4. 账号管理与折叠式「运行诊断（高级）」
- 简洁的账号、官方 API Key 自动获取、推送通道与多端入口配置，并将签名 P95 / 存储延迟 / 缓存命中率与热备份收纳至折叠式「运行诊断（高级）」面板。

![电脑端账号设置与运行诊断](docs/preview-desktop-settings.png)

### 5. 移动端 5 视图双主题总览（端口 `:26880`）

![手机端全功能 5 视图双主题总览](docs/preview-mobile-suite.png)

---

## Flutter Android 原生伴侣客户端

项目在 [`mobile_app/`](mobile_app/) 提供了完整的 **Flutter Material 3 + Kotlin 原生 Android 客户端**（包名 `com.wxreadauto.app`）：

- **直接安装**：前往本仓库 [GitHub Releases](https://github.com/shuo0007/wxread-auto/releases) 下载 `app-arm64-v8a-release.apk`（主流 64 位安卓手机推荐）或通用包 `app-release.apk`。
- **开箱自动引导权限**：
  1. 输入服务器地址（如 `http://你的服务器IP:26880` 或 NAT 映射地址）与管理密码登录（支持记住密码）；
  2. 登录后自动弹出「开启后台零冲突保护」底栏，点击「一键自动开启」，按系统提示依次点击 **允许状态栏提醒 -> 允许后台无限制运行 -> 打开微信读书前台识别开关**；
  3. 授权完成后后台守护自动启动，并支持开机/更新自动恢复，同时可在系统下拉控制中心添加 **「自动刷读」** 快捷开关。
- **本地源码构建**：
  ```bash
  cd mobile_app
  flutter pub get
  flutter build apk --release --split-per-abi
  ```
- 仓库已内置 `.github/workflows/build-apk.yml`，每次推送代码或发布 `v*` Tag 时自动执行 `flutter analyze`、`flutter test` 并构建 Release APK 自动挂载至对应 Release。

---

## 访问入口一览

| 端别 | 默认端口 | 同端口兼容路径 | 说明 |
| :--- | :--- | :--- | :--- |
| Flutter Android 原生 App | 连接任意服务端端口 | — | 独立图标、三步自动授权、开机自启保活与「自动刷读」下拉快捷磁贴 |
| 电脑端桌面工作台 | `http://服务器IP:26881/` | `/desktop` 或 `/pc` | 6 大侧栏模块、双环总览、一键续刷、24h 时间轴、700 万字控速抽屉与折叠诊断 |
| 手机端 Web 控制台 | `http://服务器IP:26880/` | `/mobile` 或 `/m` | 底部 4 Tab（总览/书架/排程/我的）、暂停时长底栏、一键续刷与直接开刷 |

---

## Docker 一键部署（推荐）

适用环境：Linux 云服务器（Ubuntu / Debian / CentOS）、群晖 / 威联通 NAS、macOS 或 Windows Docker Desktop。

```bash
# 1. 拉取仓库
git clone https://github.com/shuo0007/wxread-auto.git
cd wxread-auto

# 2. 可选：创建配置文件自定义管理密码（不复制也可直接默认参数运行）
cp .env.example .env

# 3. 构建镜像并后台一键启动
docker compose up -d --build
```

- **默认后台管理密码**：`weread123`（公网部署强烈建议通过 `WEREAD_PANEL_PASSWORD` 或网页「账号与设置」修改）。
- **Nginx 反向代理注意**：实时同步依赖 `/api/events` SSE 长连接，若经过 Nginx 反代，请关闭缓冲以获得最佳实时体验：
  ```nginx
  location /api/events {
      proxy_pass http://127.0.0.1:26881;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_buffering off;
      proxy_cache off;
      proxy_read_timeout 3600s;
  }
  ```

---

## 本地运行与开发启动

需要 Python 3.10+ 与 Node.js 20+：

```powershell
# Windows PowerShell 一键启动
python -m venv .venv
.\.venv\Scripts\pip.exe install -r backend/requirements.txt
.\start.ps1
```

```bash
# Linux / macOS 一键启动
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
chmod +x start.sh && ./start.sh
```

---

## 系统架构示意图

```mermaid
flowchart TB
    Android["Flutter Android 原生 App v2.1\n(独立图标 + 三步自动授权 + 开机保活 + 自动刷读磁贴)"] -->|"REST + SSE + /api/guard/mute"| API["FastAPI 共享核心 (GZip + SSE EventBus)"]
    Desktop["电脑端桌面工作台 :26881"] -->|"REST + SSE"| API
    Mobile["手机 Web 控制台 :26880"] -->|"REST + SSE"| API
    API --> Guard["ActivityGuardService\n(Android 守护 + 定时暂停 + 免打扰 + 3信号跨书检测)"]
    API --> Alloc["TimeAllocatorService\n(多书每日目标 / 24h 阅读时段排程)"]
    API --> Sched["SchedulerService + BookProgressEngine\n(0.3~50万字/h + 100%自动完结)"]
    Sched --> Guard
    Sched --> DB["SQLite WAL 持久连接池 + L1/L2 章节缓存"]
    Sched --> Pool["ClientRegistry (HTTP/2 共享长连接池)"]
    Pool -->|"POST /sign"| Sidecar["Node 20 V8 VM 签名沙箱 (127.0.0.1:28765)"]
    Pool -->|"登录 / 书架 / 进度 / 心跳 / 完结"| WeRead["weread.qq.com & i.weread.qq.com"]
```

---

## 常见问题 FAQ

1. **我在手机上正常看书（比如看书 B），后台在刷书 A，会不会时间重叠矛盾？**
   不会。开启 Android 原生后台守护后，你一打开微信读书 App，2 秒内服务端就会自动进入 `手读暂停中`；即使未安装 App，服务端 3 信号跨书检测也会通过全书架进度扫描和 Skill 增量自动识别你在看其他书，并立刻暂停等待。等你看完退出并经过 10 分钟静默等待后，后台自动恢复剩余时长，且你手读的时间默认自动计入今日总目标。
2. **一本书 700 万字，想按每小时 8 万字或者 30 天读完怎么设置？**
   在书架点击「精细配置」->「实时分析字数」，然后直接拖动速度滑块（`0.3~50.0 万字/小时`）或在「目标读完天数」里填 `30`，系统会自动双向换算并精确控制每次心跳推进的字数与跨章节奏，读到 100% 时自动调用微信读书官方接口标记已读完。如果只是想快速开刷，直接点「直接开刷」即可按稳妥速度立即启动。
3. **扫码后 Cookie 放着不用会过期吗？**
   调度引擎每隔 6 小时（可通过 `WEREAD_COOKIE_RENEW_HOURS` 调整）自动续期 `wr_skey`；如触发风控或需重新扫码，控制台和推送渠道（Bark / PushPlus / Server 酱 / Telegram / Webhook）会立即提醒。
4. **旧版升级到 v2.1 会丢失数据吗？**
   不会。启动时自动对现有 `data/weread.db` 执行幂等字段迁移，完整保留原有账号 Cookie、书架、计划、管理密码与历史记录。
