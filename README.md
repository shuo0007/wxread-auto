<div align="center">

# wxread-auto

**微信读书刷时长助你成为霸榜“大佬” —— 微信读书自动阅读与刷阅读时长 Docker 全栈控制台（手机端 + 电脑端双入口）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.12+](https://img.shields.io/badge/Python-3.12+-3776AB.svg)](backend/requirements.txt)
[![Node 20 VM](https://img.shields.io/badge/WRPA-Node%2020%20VM-339933.svg)](wrpa_sidecar/server.js)
[![Docker Ready](https://img.shields.io/badge/Docker-Compose%20Ready-2496ED.svg)](docker-compose.yml)

**一次部署 · 双端同源 · 微信扫码即用 · Cookie 后台保活 · 云端进度自动续接**

[双端总览](#双端界面预览) | [桌面端全功能图解](#电脑端工作台功能预览-端口-26881) | [手机端全场景预览](#手机端全功能预览-端口-26880) | [核心对比](#为什么选择-wxread-auto) | [Docker 部署](#docker-一键部署推荐) | [常见问题](#常见问题-faq)

</div>

---

**wxread-auto**（微信读书刷时长助你成为霸榜“大佬”）是一款面向服务器、VPS、NAS（群晖 / 威联通 / Unraid）与本地环境打造的**微信读书自动阅读 / 自动刷阅读时长管理平台**。不同于只能在命令行跑固定参数的传统脚本，**wxread-auto** 内置 **Node 20 VM 协议签名沙箱**、**APScheduler 定时调度引擎**与 **SQLite WAL 数据中心**，启动后**同时开放手机端（`:26880`）与电脑端（`:26881`）两套独立 Web 前端**，跨端操作实时互通，真正做到 7x24 小时无人值守自动挂机阅读，轻松稳居微信读书阅读时长榜首。

---

## 双端界面预览

![wxread-auto 双端同源界面预览](docs/ui-preview.png)

| 端别 | 默认端口 | 同端口兼容路径 | 界面特点 |
| :--- | :--- | :--- | :--- |
| 手机端 Web 控制台 | `http://服务器IP:26880/` | `/mobile` 或 `/m` | 底部 4 Tab 导航、触控进度环、底栏抽屉快速开刷，完美适配手机浏览器 |
| 电脑端桌面工作台 | `http://服务器IP:26881/` | `/desktop` 或 `/pc` | 左侧固定侧边栏、4 栏 KPI、近 7 日阅读趋势图、封面网格/列表与 CSV 导出 |

---

## 电脑端工作台功能预览（端口 :26881）

### 1. 总览看板、实时监控与近 7 日趋势
- **4 栏核心指标**：今日累计阅读（已接入官方 Skill 接口实时校对）、运行中任务数、书架藏书量与本周累计排名。
- **双段计时与走势图**：任务面板同步展示前端平滑每秒计时与服务端真实入账秒数；右侧集成近 7 日阅读时长柱状图及最近执行记录（支持一键清除记录）。

![电脑端总览看板](docs/preview-desktop-dashboard.png)

### 2. 书架管理：封面网格 / 列表视图与精确任务抽屉
- **全量书架同步**：自动读取微信读书书架分组（含隐藏/归档分组）并统计每组书目数量，支持按进度/同步时间/书名排序与列表视图切换。
- **右侧配置抽屉**：点击任意书籍直接打开配置抽屉，快速勾选阅读时长（15~120 分钟）、切换**立即开刷 / 每天定时 / 单次定时**、配置随机浮动延迟，起始章节默认**自动匹配微信读书云端最新进度**。

![电脑端书架管理](docs/preview-desktop-shelf.png)

![电脑端右侧任务配置抽屉](docs/preview-desktop-shelf-drawer.png)

### 3. 阅读计划排程与批量调度
- 每本书均可独立设定定时规则，表格直接展示**下次运行倒计时**、随机浮动范围、中文状态标签（`刷读中` / `空闲中` / `需扫码续期`）及启停开关。
- 顶部支持**全部启用 / 全部停用**批处理操作；同时支持随时修改计划时长、运行时间或终止当前任务。

![电脑端阅读计划管理](docs/preview-desktop-tasks.png)

### 4. 执行记录审计、筛选与 CSV 导出
- 完整记录每次开刷的起始与结束时间、有效入账秒数、心跳轮次及状态标签，支持按 `全部 / 刷读中 / 已完成 / 执行失败 / 已停止 / 已中断` 筛选。
- 支持将最多 500 条历史记录一键导出为 **UTF-8 BOM CSV 文件**（Excel 直接打开无乱码），或一键清空历史记录。

![电脑端执行记录与导出](docs/preview-desktop-logs.png)

### 5. 微信扫码绑定、自动头像/API Key 获取与多渠道推送
- **扫码即连**：支持微信扫码登录与异地登录 6 位 OTP 验证码弹窗，确认后自动识别微信读书头像与昵称并自动从官方 Skill 站点拉取 `API Key`。
- **保活与推送**：后台每 6 小时自动续期 Cookie，支持设定每日阅读目标分钟数、配置 **Bark / PushPlus / Server 酱 / Telegram / 自定义 Webhook** 异常提醒，并展示双端直连入口。

![电脑端微信扫码弹窗](docs/preview-desktop-qr-settings.png)

![电脑端账号与系统设置](docs/preview-desktop-settings.png)

---

## 手机端全功能预览（端口 :26880）

针对移动端浏览器单手触控重构：顶部显示签名引擎状态与`电脑版`快捷切换，底部 4 Tab 覆盖**看板实时进度环、书架分组检索、底栏抽屉快速设定时、定时计划管理、系统设置与微信扫码绑定**，与电脑端数据实时完全互通。

![手机端全功能 5 视图总览](docs/preview-mobile-suite.png)

---

## 为什么选择 wxread-auto

| 能力维度 | 传统命令行刷时长脚本 | wxread-auto 开源全栈控制台 |
| :--- | :--- | :--- |
| 交互方式 | 修改代码配置文件 + 终端黑框运行 | **手机端 + 电脑端双 Web 可视化控制台** |
| 登录与鉴权 | 手动抓包复制 Cookie，过期后脚本直接报错中断 | **网页弹出二维码微信扫码绑定** + 异地 6 位 OTP 校验 + **每 6 小时自动续期** |
| 签名与防检测 | 固定静态 Header，容易缺少 `x-wrpa-0` 或指纹失配 | **隔离 V8 VM 沙箱实时计算 `x-wrpa-0`** + `BrowserEnvFactory` 自动匹配全套设备特征 |
| 选书与进度 | 手工填 `bookId` / 章节编号，易从第一章重复刷 | **一键同步完整书架分组** + 自动读取云端 `getProgress` **无缝接续手机端阅读位置** |
| 定时与多任务 | 依赖外部 Crontab，无冲突控制 | **内置精细计划引擎**：每本书独立设定目标分钟、每日/单次定时、随机抖动与单账号互斥锁 |
| 时长校对与统计 | 仅靠脚本估计，不知是否真实入账 | **自动拉取微信读书 Skill `API Key`**，直接对照官方 `/readdata/detail` 与近 7 日趋势图 |
| 部署运维 | 手动配置 Python/Node 环境 | **`docker compose up -d --build` 一键启动**，内置异常推送（Bark / PushPlus / Server 酱 / Telegram） |

---

## 核心功能亮点

- **免手工配参数，扫码即走**：扫码登录成功即自动识别微信真实头像、昵称，并从官方 [微信读书 Skill](https://weread.qq.com/r/weread-skills) 接口自动同步专属 `API Key` 用于官方数据校准。
- **真实模拟人类阅读心跳**：支持 `txt`（`t_0/t_1`）与 `epub`（`e_0/e_1/e_3`）章节正文解密，按实际字符数推进 `co` 偏移、计算百分比 `pr`、截取真实 20 字正文摘要 `sm` 并自动跨章翻页；客户端心跳与服务端入账平滑同步，实时计时连贯不归零。
- **全中文清晰状态反馈**：`空闲中`、`刷读中`、`已完成`、`已停止`、`需扫码续期`、`执行失败`、`已中断` 全站统一中文语义，支持历史执行记录按状态筛选、一键清除与导出 CSV 报表。
- **安全与隐私友好**：未显式配置 `WEREAD_JWT_SECRET` 时首次启动自动生成 256 位随机密钥并持久化在 `./data/.jwt_secret`；SQLite 默认启用 `WAL` 并发模式避免任务读写锁库。

---

## 系统架构示意图

![wxread-auto 系统架构与双端同源拓扑](docs/architecture.png)

### 全自动阅读、进度匹配与 Cookie 保活链路

![wxread-auto 全自动阅读与保活核心链路](docs/workflow-sequence.png)

<details>
<summary>展开查看 GitHub 原生 Mermaid 架构图</summary>

```mermaid
flowchart TB
    Mobile["手机端浏览器 :26880"] -->|"HTTP /api/*"| Router["共享 FastAPI + 双端静态资源"]
    Desktop["电脑端浏览器 :26881"] -->|"HTTP /api/*"| Router
    Router --> Scheduler["APScheduler 调度引擎 (单账号互斥锁 + 6h自动续期)"]
    Router --> DB["SQLite WAL 数据库 (data/weread.db)"]
    Scheduler --> DB
    Scheduler --> Client["WeReadClient 长连接池 (IPv4 Keep-Alive)"]
    Router --> Client
    Client -->|"POST /sign"| Sidecar["Node 20 VM 签名沙箱 (127.0.0.1:28765)"]
    Client -->|"登录 / 书架 / 心跳"| WeRead["weread.qq.com & i.weread.qq.com"]
```

</details>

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

启动完成后同时打开两个 Web 入口（默认采用不常用高端口 `26880` / `26881`，避免与 `8080/3000/8000` 等常见服务冲突）：

- **手机端控制台**：`http://<服务器IP>:26880/`（也可通过 `:26881/mobile` 访问）
- **电脑端工作台**：`http://<服务器IP>:26881/`（也可通过 `:26880/desktop` 访问）
- **默认后台管理密码**：`weread123`（公网部署强烈建议通过 `WEREAD_PANEL_PASSWORD` 或网页「账号与设置」修改）

### Nginx / Caddy 反向代理参考（可选）

如果服务器仅开放域名 `443` 端口，可反代至电脑端 `26881`，需要手机界面时直接在域名后加 `/mobile` 即可：

```nginx
server {
    listen 443 ssl http2;
    server_name wxread.example.com;

    location / {
        proxy_pass http://127.0.0.1:26881;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

---

## 本地运行与开发启动

需要本地安装 Python 3.11+ 与 Node.js 20+：

```powershell
# Windows PowerShell 一键启动（自动拉起 Node VM 侧车与双端口服务）
python -m venv .venv
.\.venv\Scripts\pip.exe install -r backend/requirements.txt
.\start.ps1
```

Linux / macOS 一键启动：

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
chmod +x start.sh && ./start.sh
```

---

## 环境变量说明

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `WEREAD_PANEL_PASSWORD` | `weread123` | Web 控制台管理密码（强烈建议公网环境修改） |
| `WEREAD_JWT_SECRET` | 自动随机生成 | 登录 JWT 密钥，未设置时持久化至 `data/.jwt_secret` |
| `WEREAD_MOBILE_PORT` | `26880` | 手机端前端监听端口 |
| `WEREAD_DESKTOP_PORT` | `26881` | 电脑端前端监听端口 |
| `WEREAD_COOKIE_RENEW_HOURS` | `6` | 后台自动保活 Cookie 续期间隔（小时） |
| `WEREAD_DEFAULT_DAILY_GOAL_MINUTES` | `60` | 默认每日阅读时长目标（分钟） |
| `WEREAD_API_KEY` | 空（自动同步） | 微信读书 Skill 官方统计校准 Key |
| `TZ` | `Asia/Shanghai` | 容器与定时调度时区 |

---

## 项目目录结构

```text
wxread-auto/
├── backend/
│   ├── app/
│   │   ├── api/            # JWT 鉴权、Pydantic 模型、双端共享 REST 接口
│   │   ├── core/           # 配置加载、加密哈希与加解密、浏览器环境工厂、HTTP/WRPA 客户端
│   │   ├── models/         # SQLite WAL 初始化与异步 CRUD 仓储
│   │   ├── services/       # APScheduler 调度器、官方时长统计、多渠道消息推送
│   │   ├── launcher.py     # Node VM 侧车守护与双端口并发启动入口
│   │   └── main.py         # Mobile / Desktop 双模式 ASGI 工厂
│   ├── tests/              # pytest 单元测试与双端集成测试
│   └── requirements.txt
├── frontend/
│   ├── shared/             # 双端共享中文状态字典与 API 请求模块
│   ├── mobile/             # 手机端管理面板 (:26880)
│   └── desktop/            # 电脑端桌面工作台 (:26881)
├── wrpa_sidecar/           # Node 20 隔离 V8 VM 签名侧车服务
├── docs/                   # 系统架构图、核心流程图与双端 UI 预览图
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── start.ps1
├── start.sh
└── LICENSE
```

---

## 常见问题 FAQ

1. **会自动接续我手机上的阅读进度吗？**
   会。创建计划时起始章节保持默认「自动匹配云端进度」，开刷前系统会自动请求 `/web/book/getProgress` 拉取你在手机端最新读到的章节与字符偏移量并继续推进。
2. **扫码后 Cookie 放着不用几天会过期吗？**
   调度引擎每隔 6 小时（可通过 `WEREAD_COOKIE_RENEW_HOURS` 调整）会自动调用微信读书续期接口刷新 `wr_skey`。如长时间未续期或触发风控验证码，控制台和配置的推送渠道会即时发送提醒。
3. **支持同时刷两本书或切换不同书吗？**
   可以给任意多本书创建各自独立的定时计划。为符合正常阅读逻辑、避免同账号时间轴重叠导致官方判定无效，同一时刻单账号自动通过互斥锁排队串行阅读。
4. **如何确认时长真的同步到了微信读书官方记录？**
   登录完成后项目会自动获取你账号下的微信读书官方 Skill `API Key`，看板中的「今日累计阅读」与「近 7 日阅读趋势图」直接由官方 `/readdata/detail` 网关校准返回，与手机端《阅读统计》实时一致。

---

## 自动化测试

```powershell
# 1. Node VM 签名沙箱自检
node wrpa_sidecar/test_vm.js

# 2. 后端协议、调度与双端集成测试
$env:PYTHONPATH="backend"; .\.venv\Scripts\python.exe -m pytest backend/tests -v
```

---

## 开源协议与免责声明

1. 本仓库遵循 [MIT License](LICENSE) 开源，欢迎 Star、Issue 与 Pull Request。
2. 上传或二次分发前请确保 `.gitignore` 处于生效状态，切勿将个人 `data/weread.db`、`.jwt_secret` 与 `.env` 提交至公共仓库。
3. 本项目仅用于个人阅读时间统计研究、前后端全栈学习及合法合规场景下的个人电子书阅读辅助，使用者需遵守相关平台服务协议。
