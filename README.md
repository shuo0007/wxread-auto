<div align="center">

# wxread-auto v2.0

**微信读书刷时长助你成为霸榜“大佬” —— 微信读书自动阅读、700 万字控速推进、手机在读零冲突守卫与多书智能配时全栈平台（桌面 Web + 移动 Web + Flutter Android 原生 App）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10+-3776AB.svg)](backend/requirements.txt)
[![Node 20 VM](https://img.shields.io/badge/WRPA-Node%2020%20VM-339933.svg)](wrpa_sidecar/server.js)
[![Flutter Android](https://img.shields.io/badge/Android-Flutter%20Native%20APK-02569B.svg)](mobile_app/)
[![Docker Ready](https://img.shields.io/badge/Docker-Compose%20Ready-2496ED.svg)](docker-compose.yml)

**一次部署 · 三端互通 · 700 万字精准控速 · 手机手读零冲突避让 · 24h 多书智能配时 · 宣纸浅色 / 曜石深色双主题**

[v2.0 升级亮点](#v20-核心引擎升级) | [界面预览](#双主题界面与核心功能预览) | [Flutter Android 原生 App](#flutter-android-原生伴侣客户端) | [Docker 部署](#docker-一键部署推荐) | [系统架构](#系统架构示意图) | [常见问题](#常见问题-faq)

</div>

---

**wxread-auto**（微信读书刷时长助你成为霸榜“大佬”）是一款面向服务器、VPS、NAS（群晖 / 威联通 / Unraid）与 Android 手机打造的**微信读书自动阅读与精细化排程平台**。内置 **Node 20 V8 VM 协议签名沙箱**、**SQLite WAL 持久连接池**、**HTTP/2 共享长连接客户端**与 **SSE 实时推送引擎**，部署后同时提供 **桌面端控制台（`:26881`）**、**移动应急 Web（`:26880`）** 以及 **Flutter Android 原生 App（含系统级 `UsageStatsManager` 微信读书前台零冲突守卫与下拉快捷磁贴）**。

---

## v2.0 核心引擎升级

1. **字数感知控速与完结推进引擎**
   - 专为百万至 **700 万字超长篇网文**打造：自由设定 `0.3 ~ 50.0 万字/小时` 阅读速度，或直接输入「目标读完天数」双向实时反推所需速度，并按 `拟真精读 / 高效速读 / 极速推进` 自动分级提示。
   - **三层字数解析 + O(1) 前缀和**：自动拉取全书字数与章节字数，支持跨章平滑滚进（单次 30s 心跳最多跨 3 个内容章，自动跳过 0 字封面/目录页）。
   - **防回退进度同步与 100% 自动完结**：默认 `cloud_latest` 取手机云端与本地较新进度绝不倒退；抵达 100% 自动调用官方 `/web/book/markStatus` 标记已读完，并按设定执行「停刷 / 自动切下一本书 / 循环重读」。
2. **手机永远优先 · 跨书零冲突在读守卫**
   - 彻底解决「你在手机上看书 A，后台同时刷书 B 导致时长重叠矛盾」的问题。
   - **双层四重防护**：
     - **Android 原生客户端守卫**：通过 `UsageStatsManager` 每 2 秒监听 `com.tencent.weread` 前台状态，打开微信读书 2 秒内自动静默服务端；同步支持系统下拉控制中心「`wxread 避让`」快捷磁贴。
     - **服务端 3 信号跨书探测**：自动扫描 `shelf/sync` 全书架任意书目进度变化 + 同书 `getProgress.appId` 设备指纹比对 + 官方 Skill `/readdata/detail` 增量核对。
     - **网页顶部一键「我在看书」静音开关** + **静态免打扰禁刷时段**（默认晚间 `19:00-23:59` 强免打扰）。
   - **长时手读和平等待**：你在手机上连续看 3~5 小时也不报错中断，挂机进入 `避让手机中` 状态，等你退出手机阅读并静默冷却（默认 10 分钟）后自动续刷剩余配额；且手机手读时长默认自动计入今日总目标，避免时长虚高。
3. **多书智能配时与 24 小时甘特调度**
   - 3 大开箱作息预设：`空闲穿插 + 晚间免打扰（推荐）`、`睡眠专属零冲突`、`全天候见缝插针`。
   - 3 种多书分配策略：`按截止天数冲刺`、`按书籍权重比例`、`按优先级逐本刷完`，支持单书余量封顶与盈余自动重分配、20~45 分钟拟真切片与随机休息间隔、每日安全硬上限，每日凌晨 `00:05` 自动重算。
4. **工业级性能与可观测性**
   - SQLite WAL 持久化异步读写池、L1 内存 LRU + L2 SQLite 章节正文双层缓存、共享 `ClientRegistry` HTTP/2 长连接池、`/api/events` SSE 毫秒级推送（零闪烁局部 DOM 更新）、GZip 压缩、WRPA/WeRead/SQLite P95 性能遥测与一键在线热备份 `.db`。

---

## 双主题界面与核心功能预览

全站采用 **「宣纸墨韵」双主题设计**：浅色模式为宣纸暖白（`#F7F5F0`），深色模式为深邃曜石（`#0F1115`），支持零闪烁自动跟随系统或手动一键切换。

### 1. 桌面工作台：总览看板（宣纸浅色 & 曜石深色）
- 顶部集成「我在看书」全局静音避让开关、主题切换与 SSE 实时推送状态；Hero 卡片采用**双环仪表盘**（外环=今日总进度，内环=自动挂机与手机手读占比）。

![电脑端总览看板 - 宣纸浅色](docs/preview-desktop-dashboard.png)

![电脑端总览看板 - 曜石深色](docs/preview-desktop-dashboard-dark.png)

### 2. 多书智能配时、24 小时甘特时间轴与免打扰守卫
- 一屏统览 3 大作息预设、24 小时可视化甘特图（允许挂机窗 / 红色斜纹免打扰区 / 书籍切片 / 当前红线指针）、今日切片清单（支持一键跳过/重算）及全书预计读完日期（ETA）。

![电脑端多书智能配时与 24h 甘特图](docs/preview-desktop-smart.png)

### 3. 700 万字双向控速抽屉
- 点击书架任意书籍展开右侧抽屉，支持一键「实时分析字数」、滑动设定 `0.3~50.0 万字/小时` 或反推目标读完天数，并勾选是否纳入「智能配时」自动排程池。

![电脑端 700 万字双向控速任务抽屉](docs/preview-desktop-shelf-drawer.png)

### 4. 系统性能遥测与 SQLite 在线热备份
- 实时展示 WRPA 签名 P95、微信读书接口 RTT P95、SQLite WAL P95、章节缓存命中率与 SSE 连接数，并支持一键下载一致性 SQLite 热备份文件。

![电脑端性能遥测与账号设置](docs/preview-desktop-settings.png)

### 5. 移动端 5 视图双主题总览（端口 `:26880`）

![手机端全功能 5 视图双主题总览](docs/preview-mobile-suite.png)

---

## Flutter Android 原生伴侣客户端

项目在 [`mobile_app/`](mobile_app/) 提供了完整的 **Flutter Material 3 + Kotlin 原生 Android 客户端**（包名 `com.wxreadauto.app`）：

- **直接安装**：前往本仓库 [GitHub Releases](https://github.com/shuo0007/wxread-auto/releases) 下载 `app-arm64-v8a-release.apk`（主流 64 位安卓手机推荐）或通用包 `app-release.apk`。
- **多服务器档案 + SSE 实时推送**：支持保存多个自建节点（如 `http://你的服务器IP:26880` 或 NAT 映射地址），秒连后台并与桌面端数据 100% 互通。
- **开启零冲突原生守卫**：
  1. 在 App 底部进入「设置」-> 点击「去授权」开启 Android **使用情况访问权限（Usage Access）**；
  2. 打开「开启前台常驻守卫服务」开关，之后只要你在手机上打开官方《微信读书》，2 秒内服务端自动进入避让；
  3. 也可在 Android 下拉快捷控制中心编辑磁贴，拖出 **「wxread 避让」** 一键开关。
- **本地源码构建**：
  ```bash
  cd mobile_app
  flutter pub get
  flutter build apk --release --split-per-abi
  ```
- 仓库已内置 `.github/workflows/build-apk.yml`，每次推送代码或发布 `v*` Tag 时自动执行 `flutter analyze`、`flutter test` 并构建 Release APK。

---

## 访问入口一览

| 端别 | 默认端口 | 同端口兼容路径 | 说明 |
| :--- | :--- | :--- | :--- |
| Flutter Android 原生 App | 连接任意服务端端口 | — | 含原生 `UsageStatsManager` 前台零冲突守卫与系统下拉快捷磁贴 |
| 电脑端桌面工作台 | `http://服务器IP:26881/` | `/desktop` 或 `/pc` | 6 大侧栏模块、双环看板、24h 甘特图、700 万字控速抽屉、遥测与热备份 |
| 手机端应急 Web 控制台 | `http://服务器IP:26880/` | `/mobile` 或 `/m` | 底部 4 Tab、双主题、智能配时与单书计划双视图，无需装 App 应急可用 |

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
- **Nginx 反向代理注意**：v2.0 使用 `/api/events` SSE 实时推送，若经过 Nginx 反代，请关闭缓冲以获得最佳实时体验：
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
    Android["Flutter Android 原生 App\n(Kotlin UsageStats 守卫 + 快捷磁贴)"] -->|"REST + SSE + /api/guard/mute"| API["FastAPI 共享核心 (GZip + SSE EventBus)"]
    Desktop["电脑端桌面工作台 :26881"] -->|"REST + SSE"| API
    Mobile["手机应急 Web :26880"] -->|"REST + SSE"| API
    API --> Guard["ActivityGuardService\n(Android 静音 + DND + 3信号跨书探测)"]
    API --> Alloc["TimeAllocatorService\n(多书预算 / 24h 甘特切片)"]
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
   不会。开启 Android 原生守卫后，你一打开微信读书 App，2 秒内服务端就会进入 `避让手机中` 静默暂停；即使未安装 App，服务端 3 信号跨书探测也会通过全书架进度扫描和 Skill 增量自动识别你在看其他书，并立刻避让等待。等你看完退出并经过 10 分钟静默冷却后，后台自动续刷剩余时长，且你手读的时间默认自动计入今日总目标。
2. **一本书 700 万字，想按每小时 8 万字或者 30 天读完怎么设置？**
   在书架或计划抽屉中点击「实时分析字数」，然后直接拖动速度滑块（`0.3~50.0 万字/小时`）或在「目标读完天数」里填 `30`，系统会自动双向换算并精确控制每次心跳推进的字数与跨章节奏，读到 100% 时自动调用微信读书官方接口标记已读完。
3. **扫码后 Cookie 放着不用会过期吗？**
   调度引擎每隔 6 小时（可通过 `WEREAD_COOKIE_RENEW_HOURS` 调整）自动续期 `wr_skey`；如触发风控或需重新扫码，控制台和推送渠道（Bark / PushPlus / Server 酱 / Telegram / Webhook）会立即提醒。
4. **旧版升级到 v2.0 会丢失数据吗？**
   不会。v2.0 启动时会自动对现有 `data/weread.db` 执行幂等字段迁移，完整保留原有账号 Cookie、书架、计划、管理密码与历史记录。
