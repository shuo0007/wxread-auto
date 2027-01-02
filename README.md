<div align="center">

<img src="docs/brand-icon.png" alt="wxread-auto brand icon" width="96" height="96" />

# wxread-auto v3.3

**微信读书刷时长助你成为霸榜“大佬”：微信读书自动阅读、主页空闲随机模式、700 万字自动测字控速、大白话交互时间表、Android 4x1 桌面小组件、单机一键跳转微信扫码与高灵敏手机阅读检测全栈平台（React 19 精密极简 Web 工作台 + Flutter Android 原生 App）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10+-3776AB.svg)](backend/requirements.txt)
[![React 19 + Vite 6](https://img.shields.io/badge/Web-React%2019%20%2B%20Tailwind%20v4-2563EB.svg)](web/)
[![Node 20 VM](https://img.shields.io/badge/WRPA-Node%2020%20VM-339933.svg)](wrpa_sidecar/server.js)
[![Flutter Android](https://img.shields.io/badge/Android-Flutter%20v3.3%20APK-02569B.svg)](mobile_app/)
[![Docker Ready](https://img.shields.io/badge/Docker-Multi--Stage%20Ready-2496ED.svg)](docker-compose.yml)

**防爆破登录锁 · 4x1 桌面小组件 · 单机保存二维码打开微信 · 书架实时停止与批量入池 · 交互式 7 日趋势 · 多节点测速切换 · 全功能 App 配置闭环**

[v3.3 全栈体验与安全升级](#v33-全栈功能补齐安全加固与原生体验升级) | [v3.2 界面精修](#v32-体验精修与大白话时间表升级) | [v3.1 核心亮点](#v31-全端体验升级与核心修复) | [界面预览](#双主题界面与核心功能预览) | [Flutter Android 原生 App](#flutter-android-原生伴侣客户端) | [Docker 部署](#docker-一键部署推荐) | [系统架构](#系统架构示意图) | [常见问题](#常见问题-faq)

</div>

---

**wxread-auto**（微信读书刷时长助你成为霸榜“大佬”）是一款面向服务器、VPS、NAS（群晖 / 威联通 / Unraid）与 Android 手机打造的**微信读书自动阅读与精细化排程平台**。后端内置 **Node 20 V8 VM 协议签名沙箱**、**SQLite WAL 持久连接池**、**HTTP/2 共享长连接客户端**、**IP 登录防爆破限流器**与 **SSE 实时同步引擎**；前端采用 **React 19 + Vite 6 + Tailwind CSS v4 + TanStack Query/Virtual** 精密极简工作台，并与 **Flutter Android 原生 App（含 4x1 桌面小组件）** 保持统一设计语言与毫秒级数据同步，部署后同时提供 **桌面端工作台（`:26881`）**、**移动端纯触控 Web（`:26880`）** 以及 **Android 原生客户端**。

---

## v3.3 全栈功能补齐、安全加固与原生体验升级

1. **后端防爆破安全加固与排程一致性修复**
   - `POST /api/panel/login` 新增基于客户端 IP 的滑动窗口防爆破限流（15 分钟内连续 5 次密码错误触发 `429 Too Many Requests` + `Retry-After` 响应头，并通过已配置推送通道实时告警，同时汇总至 `/api/system/telemetry` 安全面板）。
   - 修复跳过今日排程切片时 APScheduler 作业 ID（`alloc_slice_{id}`）清理不彻底问题，并将后端容量/上限提醒统一换算为小时制文案。
   - 新增幂等接口 `POST /api/tasks/batch-add-smart`，支持书架批量将多本书一键纳入自动排程池。
2. **Android 原生 App 全面闭环与桌面 4x1 小组件**
   - **纯原生 4x1 桌面小组件**：直接在手机桌面查看今日阅读小时、目标达成率、当前在刷书名/状态，并支持一键「暂停挂机 / 恢复挂机」与实时刷新。
   - **单机续期直达微信**：扫码弹窗新增「保存二维码并打开微信」按钮，一键将二维码高清写入相册并自动唤起微信扫一扫，单部手机即可无缝完成登录续期。
   - **配置能力 100% 追平 Web**：App 端配齐三模式定时选择器（立即开刷 / 每天定时 / 单次定时）、`免打扰与手读冷却设置`、`阅读目标 / API Key / 推送 / 改密`、`全部执行记录`状态筛选页与`多服务器节点测速切换`；同时为所有「清除记录」操作增加二次确认弹窗。
   - **守护与生命周期增强**：Android `WeReadDetectorHub` 自动同步服务端动态冷却时长、增加 25 秒息屏静默防抖；SSE 401 自动登出清理、App 回到前台自动重连刷新，并落地内存 LRU + 磁盘双层封面缓存 `BookCoverTile`。
3. **书架、总览与桌面悬浮条交互升级（App + Web 同步）**
   - **书架**：在刷书籍直接显示呼吸绿点与红色「停止」按钮，已建计划显示「已排」标签；新增「未读完 / 已建计划」快捷筛选、多维度排序、一键「批量入池」，快速开刷自动记住上次时长与配速（默认 `1h`）。
   - **总览**：刷书进度超过 4 本自动折叠（支持一键展开/收起，App 支持右滑配置、左滑标已读完）；近 7 日柱状图支持点击任意日期柱高亮查看精确时长与目标达成率。
   - **桌面端悬浮 Dock**：`LiveReadingDock` 收敛为右下角 `390px` 精致悬浮卡，不再遮挡书架与排程列表底部内容。

---

## v3.2 体验精修与大白话时间表升级

1. **首页稳定性根治（Android App）**
   - 彻底修复 `models.dart` 中布尔值字段在 JSON 反序列化时强转数值引发的 `TypeError`（根治首页停留在骨架屏的问题），补全 `progress_books` / `idle_random` / 任务封面的冷启动缓存快照，并新增加载异常重试状态卡。
2. **「24 小时阅读与免打扰时间轴」升级为交互式大白话时间表**
   - 顶部实时播报当前北京时刻状态（如「现在 21:06 · 处于晚间免打扰，自动挂机休眠」），点击色块即时展示起止时间、书名或免打扰说明，补齐中文图例；下方按 **凌晨 / 上午 / 下午 / 晚间** 四时段清晰列出挂机与免打扰行程。
3. **「排程」页大厂极简重构（App + Web 同步）**
   - 「单书计划」告别满屏大芯片与多按钮堆叠，升级为「左真实书封 + 4px 进度条 + 单行紧凑参数 + 右侧单一主按钮与配置图标」高密度卡片；改速、定时、入排程、看记录与删除统一收进配置抽屉。
4. **「我的」页分组瘦身与顶栏净化**
   - 移除顶栏不雅观的二维码扫描图标；「我的」页顶部新增精简微信读书账号卡，后台权限在「全部就绪」时自动折叠为单行绿标条目（点击展开明细），外观主题采用单行紧凑三选胶囊「自动 / 浅色 / 深色」彻底告别换行。

---

## v3.1 全端体验升级与核心修复

1. **主页「空闲随机模式」一键开启**
   - 直接在首页设定每日目标小时（`2h / 4h / 6h / 8h / 自定义`），自动聚合所有已建计划且未读完的书籍，按各自设定时长随机抽取并切分为自然片段（25~55 分钟），打散分布在空闲窗口中且片段间强制随机休息 15~45 分钟，配合免打扰与手机看书检测避让，绝不连轴硬刷，刷满当日小时数自动停手。
2. **全站统一小时制与界面全面瘦身**
   - 近 7 日趋势柱状图（`10.1h / 13.3h`）、单次刷读时长（`0.5h / 1h / 2h / 3h / 5h / 自定义最高 12h`）、每日阅读目标与安全上限统一采用小时单位；
   - 精简顶栏胶囊、书架单行紧凑按钮与配置抽屉（高级选项默认折叠），修复免打扰时段误标为「手读暂停中」文案并移除冗余重复按钮。
3. **主页「刷书进度」与长按设为已读完 + 书架「详细刷读记录」**
   - 主页合并展示在刷与已建计划书籍的封面、进度条、当前章节与剩余小时；**长按进度卡**即可一键设为已读完（同步微信读书官方 `/web/book/markStatus` 并自动停刷该书计划）或取消已读完；
   - 书架点击任意书籍直接打开 **「书籍详情与详细刷读记录」**，查看单书累计刷读小时、云端总时长、刷读次数及每次执行的日期时段、心跳轮次、起止章节、进度增量、推进字数、配速与触发来源。
4. **自动字数补全（免手动测字数）与测字数 500 根治**
   - 彻底修复 `analyze_book` 参数错配 500 问题与进度防归零保护；同步书架或服务启动时自动在后台静默补全每本书的真实字数并在书架直接显示，界面移除繁琐的手动「测字数」按钮。
5. **Android 高灵敏前台检测与双通道实时通知（`v3.1.0`）**
   - 升级 `WeReadDetectorHub` 状态机（亮屏 800ms 轮询、息屏休眠省电、独立网络线程自动重试、过滤微信读书内部切页 `ACTIVITY_PAUSED` 彻底消除误判抖动），并提供可选 **「极速无障碍增强（0ms 窗口包名识别，不读取屏幕内容）」**；
   - 双通道通知：常驻守护条实时显示冷却倒计时与「立即恢复 / 暂停 1 小时」按钮，冷却到期自动切回待命态；状态切换时弹出 4.5 秒自动收起的高优确认横幅。

---

## v3.0 精密极简重构与工业级性能

1. **Linear / Vercel 级精密视觉系统（三端严格同步）**
   - 采用 **Zinc 冷静浅灰（`#FAFAFA` / `#FFFFFF` / `#09090B`）** 与 **Graphite 深邃石墨（`#09090B` / `#111113` / `#FAFAFA`）** 双主题体系，全站收敛为单一克制钴蓝强调色（`#2563EB` / `#3B82F6`），彻底消除浅色模式暗色大卡片割裂感与多余阴影噪点。
   - 统一 `1px` 发丝线边框、严谨圆角层级（容器 `12px` / 控件 `8px` / 胶囊 `999px`）、`@phosphor-icons/react` 统一描边图标与 `tabular-nums` 等宽数字排版。
   - 首页重构为 **纵向精密工作流**：顶部 `DualRingGauge` 今日阅读指标条 -> 正在阅读 / 一键续刷 -> 单行「手机阅读自动检测」状态栏 -> 7 日趋势与精简记录；跨 Tab 常驻轻量悬浮胶囊 **`LiveReadingDock`**。
2. **工业级前端架构与渲染性能**
   - **现代编译产物 + 1 年强缓存**：彻底取代传统内联字符串拼接与 CDN 运行时解析，迁移至 **React 19 + TypeScript + Vite 6 + Tailwind v4**，输出带内容哈希的静态分包，由 FastAPI 挂载 `/assets/*` 返回 `Cache-Control: public, max-age=31536000, immutable`（HTML 壳返回 `no-cache`），配合多阶段 `Dockerfile` 一键打包。
   - **局部 1 秒高频隔离渲染**：`LiveReadingDock` 与阅读计时器拆分为独立计时叶子组件（Web 独立 `useState` / Flutter 独立 `ValueNotifier<int> clockTick`），每秒仅重绘计时文本本身，零整树重渲染。
   - **SWR 瞬时冷启动 + 乐观更新 + 虚拟列表**：Web 端接入 `@tanstack/react-query` + `@tanstack/react-virtual`（书架与长日志平滑虚拟滚动）及 SSE 精准缓存合并；Flutter App 接入 `SharedPreferences` 冷启动秒开快照与全操作乐观更新（失败自动回滚）。
   - **纯 GPU 动效**：Web 采用 `motion/react`（`LazyMotion` + `domAnimation`），进度条全面改用 `transform: scaleX()` 合成层动画，完整尊重 `prefers-reduced-motion`。
3. **严格区分「桌面效率」与「移动纯触控」交互人体工学**
   - **桌面端（`>= 1024px` 宽屏非触控）**：专属按需懒加载 **`Cmd / Ctrl + K` 命令面板**，支持全书架搜索、直达开刷、快速暂停与页面切换。
   - **移动端 Web 与 Flutter App**：**100% 纯触控优先，零键盘快捷键与提示**；高频操作前移至单手触达区（首页一键续刷、书架分组筛选与「直接开刷」、自动排程内联速选速度档与一键启停、跨页悬浮 `LiveReadingDock` 随时暂停/停止）。
4. **Android 原生保活与独立品牌资产延续**
   - 保留独立矢量品牌图标与双主题原生 Splash、一键三步自动授权（通知 -> 电池白名单 -> 微信读书前台识别）、`WeReadBootReceiver` 开机/更新自启恢复与系统下拉「自动刷读」快捷磁贴。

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
4. **工业级后端性能与可观测性**
   - SQLite WAL 持久化异步读写池、L1 内存 LRU + L2 SQLite 章节正文双层缓存、共享 `ClientRegistry` HTTP/2 长连接池、`/api/events` SSE 毫秒级推送、GZip 压缩、P95 运行诊断与一键在线热备份 `.db`。

---

## 双主题界面与核心功能预览

全站采用 **Zinc 冷静浅色（`#FAFAFA` / `#FFFFFF`）与 Graphite 深邃石墨（`#09090B` / `#111113`）双主题设计**，支持零闪烁自动跟随系统或手动一键切换。

### 1. 桌面工作台：总览看板（Zinc 浅色 & Graphite 深色）
- 顶部集成快捷命令搜索（`Cmd/Ctrl+K`）、书架同步、「暂停挂机」时长下拉菜单与主题切换；主体采用纵向精密流布局，融合双环仪表盘、一键续刷、手机阅读自动检测状态栏、7 日趋势与跨页悬浮 `LiveReadingDock`。

![电脑端总览看板 - Zinc 浅色](docs/preview-desktop-dashboard.png)

![电脑端总览看板 - Graphite 深色](docs/preview-desktop-dashboard-dark.png)

### 2. 多书自动排程、24 小时时间轴与免打扰设置
- 一屏统览 3 大作息预设、24 小时可视化时间轴（允许挂机时段 / 免打扰时段 / 已排阅读时段 / 当前时刻红线）、今日阅读时段清单及多书内联开关与速选配速档位。

![电脑端多书自动排程与 24h 时间轴](docs/preview-desktop-smart.png)

### 3. 700 万字双向控速抽屉
- 虚拟化书架支持微信读书分组筛选、一键「直接开刷」或点「精细配置」展开右侧抽屉：实时分析字数、滑动设定 `0.3~50.0 万字/小时` 或反推目标读完天数，并一键加入「自动排程」计划池。

![电脑端 700 万字双向控速任务抽屉](docs/preview-desktop-shelf-drawer.png)

### 4. 账号管理与折叠式「运行诊断（高级）」
- 简洁的账号、官方 API Key 自动获取、推送通道与多端入口配置，并将签名 P95 / 存储延迟 / 缓存命中率与热备份收纳至折叠式「运行诊断（高级）」面板。

![电脑端账号设置与运行诊断](docs/preview-desktop-settings.png)

### 5. 移动端纯触控 5 视图双主题总览（端口 `:26880`）
- 零键盘提示、大触控热区、底部 4 Tab + 跨页悬浮 `LiveReadingDock` 胶囊。

![手机端全功能 5 视图双主题总览](docs/preview-mobile-suite.png)

---

## Flutter Android 原生伴侣客户端

项目在 [`mobile_app/`](mobile_app/) 提供了完整的 **Flutter Material 3 + Kotlin 原生 Android 客户端**（`v3.3.0`，包名 `com.wxreadauto.app`）：

- **直接安装**：前往本仓库 [GitHub Releases](https://github.com/shuo0007/wxread-auto/releases) 下载 `app-arm64-v8a-release.apk`（主流 64 位安卓手机推荐）或通用包 `app-release.apk`。
- **v3.0 原生体验同步**：
  1. 同步切换至 Zinc 浅色 / Graphite 深色 + 钴蓝 Linear 精密主题；
  2. 冷启动直接从本地 `SharedPreferences` 恢复上次看板快照，零白屏等待；
  3. 新增跨页悬浮 `LiveReadingDock` 胶囊，并通过独立 `ValueNotifier<int> clockTick` 实现局部 1 秒计时更新；
  4. 登录后自动弹出「开启后台零冲突保护」引导卡，一键三步完成状态栏提醒、电池白名单与微信读书前台识别授权，并支持开机/更新自动恢复及系统下拉「自动刷读」快捷磁贴。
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
| Flutter Android 原生 App | 连接任意服务端端口 | 无 | 独立图标、三步自动授权、冷启动秒开、悬浮阅读胶囊与「自动刷读」磁贴 |
| 电脑端桌面工作台 | `http://服务器IP:26881/` | `/desktop` 或 `/pc` | Linear 精密侧栏、`Cmd/Ctrl+K` 命令面板、双环总览、24h 时间轴与虚拟化书架 |
| 手机端纯触控 Web | `http://服务器IP:26880/` | `/mobile` 或 `/m` | 纯触控底部 4 Tab、跨页悬浮 `LiveReadingDock`、暂停时长底栏与直接开刷 |

---

## Docker 一键部署（推荐）

适用环境：Linux 云服务器（Ubuntu / Debian / CentOS）、群晖 / 威联通 NAS、macOS 或 Windows Docker Desktop。`Dockerfile` 采用 Node 20 -> Python 3.12 多阶段构建，自动编译生产版前端资源。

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
# 1. 编译前端生产包（仅首次或修改前端后执行）
cd web
npm ci
npm run build
cd ..

# 2. Windows PowerShell 一键启动
python -m venv .venv
.\.venv\Scripts\pip.exe install -r backend/requirements.txt
.\start.ps1
```

```bash
# Linux / macOS 一键启动
(cd web && npm ci && npm run build)
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
chmod +x start.sh && ./start.sh
```

---

## 系统架构示意图

```mermaid
flowchart TB
    Android["Flutter Android 原生 App v3.0\n(Linear双主题 + 冷启动SWR + 独立clockTick + 三步自动授权)"] -->|"REST + SSE + /api/guard/mute"| API["FastAPI 共享核心 (GZip + SSE + Immutable /assets)"]
    Desktop["React 19 桌面工作台 :26881\n(Cmd+K命令面板 + TanStack Virtual)"] -->|"REST + SSE"| API
    Mobile["React 19 纯触控移动 Web :26880\n(LiveReadingDock + 零快捷键提示)"] -->|"REST + SSE"| API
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
4. **旧版升级到 v3.0 会丢失数据吗？**
   不会。后端完整兼容现有 `data/weread.db` 与 `.env`，重启或重新构建容器后无缝保留原有账号 Cookie、书架、计划、管理密码与历史记录。
