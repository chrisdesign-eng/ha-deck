# 寓控中枢 HomeDeck 服务端

版本：**2.4.0** · Node.js 20+ · Docker / 本地运行

给 Home Assistant 用的全屋控制面板：3D 户型、设备卡片、天气与空气、摄像头监控墙、门铃、智能管家、地震预警。适配电脑、iPad 和 iPhone，支持简体中文、繁體中文和 English。有两种用法：

| | 单文件版 | 服务端版（推荐） |
|---|---|---|
| 在哪里 | [`standalone/ha-deck.html`](standalone/ha-deck.html) | 本仓库根目录 |
| 怎么部署 | 放进 HA 配置目录的 `www` 文件夹，用 `http://HA地址:8123/local/ha-deck.html` 打开 | 在自己的服务器上用 Docker 运行 |
| HA 令牌 | 保存在各个浏览器里 | 只保存在服务器上 |
| 设置和户型 | 每台设备各存一份 | 所有设备共用 |
| 账号登录、家庭成员 | — | ✓ |
| 智能管家（AI）、MCP 语音设备、Telegram / 企业微信机器人 | — | ✓ |
| 安防推送、地震预警、门铃抓拍 | — | ✓ |

## 开发与检查

```bash
npm ci
npm test
npm audit --omit=dev
```

测试在临时数据目录中启动真实服务，覆盖页面与资源、初始化、会话、管理员与家庭成员权限、设置密钥脱敏、异常 Cookie，以及重启后数据保留，不会连接真实 Home Assistant。GitHub Actions 会在 Node.js 20 和 22 上运行测试并检查 Docker 构建。

完整功能测试（端口 18099、18123、18202 需要空闲）：

```bash
npm run test:e2e
```

它启动一个模拟的 Home Assistant（`e2e/mock-ha.js`），覆盖初始化、登录保护、设备控制中转、智能管家快速通道和大模型工具调用、MCP、提醒推送、地震预警、门铃抓拍与开门、摄像头快照与 HLS 转发、3D 模型上传、备份还原和配置自愈，共 76 项。

### 修改面板界面

面板源码在 `web/src/`：`deck.html` 是主体，`m_*.js / .css / .html` 是各功能模块，`en.tsv` 是英文界面翻译表。`public/index.html` 和 `standalone/ha-deck.html` 都由构建脚本生成，不要直接改。需要 Python 3 和 Node.js：

```bash
(cd web/tools/s2t && npm install)   # 只需一次，用于生成繁体中文对照表
npm run build:web
```

构建会更新 `public/index.html`（服务端页面）和 `standalone/ha-deck.html`（单文件版），并生成预览用的 `web/ha-deck.html`（不提交）。界面里新增中文文字后，构建会列出 `en.tsv` 里还缺的英文翻译。第三方库（three.js、hls.js）、示例户型和图标放在 `public/vendor/`，两个版本共用。自带的 3D 户型 `public/vendor/sample.glb` 由 `web/tools/make-house.py` 生成（房间、墙、门窗和家具都写在这个脚本里，改完运行 `python3 web/tools/make-house.py public/vendor/sample.glb`）；也可以直接换成别的 .glb。之后运行 `python3 web/build.py`。如果模型的墙是整层高，可以先用 `web/tools/cut-walls.py` 把墙截低，俯视时才看得到房间。

## 仓库与数据

- `server.js`：HTTP 与 WebSocket 服务入口。
- `lib/`：账号、设置、HA、AI、提醒和门铃等模块。
- `public/`：面板和本地静态资源。
- `test/`：服务集成测试（`npm test`）。
- `e2e/`：模拟 Home Assistant 的完整功能测试（`npm run test:e2e`）。
- `web/`：面板源码和构建脚本。
- `standalone/`：单文件版，由 `web/` 构建生成。
- `data/`：账号、会话、令牌与用户数据；运行时创建，已加入忽略规则。

不要提交真实 HA 令牌、AI 密钥、备份文件或 `.env`。首次启动后立即创建管理员账号。

## 本次验证范围

2.1.1 已在本机 Node.js 20 / 24 上通过基础服务集成测试和依赖检查。尚未执行 Docker 构建（本机未安装 Docker），也未连接真实 HA、摄像头、门锁或消息推送；这些功能需要在实际设备上验收。前端内置第三方库不在 npm 依赖审计范围内。

## 项目介绍

寓控中枢是一个给 Home Assistant 用的全屋控制面板，带 3D 户型。服务端版本运行在你自己的服务器上，在单文件版的基础上增加了：

- **账号登录**：管理员和家庭成员两种角色。HA 令牌只保存在服务器上，浏览器和手机拿不到。
- **多设备共用**：设置、户型、3D 模型都存在服务器上，手机、平板、电脑打开都一样。每台设备还可以选自己的显示方案。
- **登录保护**：1 小时内输错 3 次密码的网络地址会被封禁 24 小时（次数和时长可调），并记入消息。
- **智能管家**：用一句话控制全屋，支持语音输入。常用指令走本地快速通道，不消耗 AI 额度；复杂的话交给大模型。支持 DeepSeek、通义千问、豆包、Kimi、OpenAI、本地 Ollama 等 OpenAI 兼容接口，以及 Claude。
- **语音设备接口（MCP）**：小智 AI、ESP32 语音硬件和其他 MCP 客户端可以控制设备。小智接入点由服务端主动连接，不需要公网端口。
- **消息机器人**：在 Telegram 或企业微信里发消息控制设备。
- **安防提醒**：门窗、漏水、烟雾燃气、门锁未锁、离家有人、门铃，按「任何时候 / 夜间 / 全家离开」等条件推送到 HA 手机 App、Bark、PushPlus（微信）、ntfy、Telegram 或企业微信群。
- **地震预警**：实时接收四川、福建、重庆地震局和中国地震台网的预警（Wolfx 数据），按你家的位置估算烈度和横波到达时间。达到条件时所有面板全屏倒计时、语音播报，并推送到手机。
- **智能门铃**：门铃响时所有面板弹出门口实时画面，滑动开门；服务端自动抓拍照片并保存。
- **摄像头**：支持 HLS 视频流（画质好、省流量，iPhone/iPad 原生播放，其他浏览器用内置的 hls.js），不支持视频流的摄像头自动用 MJPEG。画面都经服务端转发，浏览器不需要 HA 令牌。监控墙可以 1 / 4 / 9 画面翻页查看。
- **门铃抓拍记录**：按日期浏览门铃抓拍，可以下载，管理员可以删除。
- **备份与还原**：一键下载全部设置、账号、户型和模型。
- **配置自愈**：配置文件损坏时自动从备份恢复。

面板本身的功能（3D 户型和模型导入、多楼层、浮动卡片、侧边栏组件、能耗统计、热水器、天气动态背景、空气质量、24 小时与 7 天预报、图标素材库、屏保、自定义代码、繁体中文和英文界面等）在服务端版和单文件版里都有。

## 部署

需要一台能访问 Home Assistant 的机器：NAS（群晖、威联通、Unraid）、PVE 虚拟机、普通 Linux 服务器或树莓派都可以。

### 用 Docker（推荐）

把整个 `ha-deck-server` 文件夹放到服务器上，在文件夹里运行：

```bash
docker compose up -d --build
```

然后用浏览器打开 `http://服务器IP:8099`，按提示创建管理员账号并填写 HA 地址和长期访问令牌。

**拉不到 Docker 镜像时**（国内网络常见），换成镜像源：

```bash
NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine \
NPM_REGISTRY=https://registry.npmmirror.com \
docker compose up -d --build
```

也可以把 `docker-compose.yml` 里 `NODE_IMAGE` 的默认值直接改成你能访问的镜像地址。

### 不用 Docker

需要 Node.js 20 或更高版本：

```bash
npm ci --omit=dev
node server.js
```

常驻运行可以用 systemd 或 pm2。环境变量：

| 变量 | 说明 | 默认值 |
|---|---|---|
| `PORT` | 监听端口 | `8099` |
| `DATA_DIR` | 数据目录 | `./data` |
| `HA_URL`、`HA_TOKEN` | 首次启动时直接连接 HA（可选） | 无 |
| `TRUST_PROXY` | 在反向代理后面时设为 `1`，用来识别真实 IP | 不启用 |

## 长期访问令牌怎么拿

在 Home Assistant 左下角点你的用户名，进入「安全」页，滚到最下面的「长期访问令牌」，点「创建令牌」，复制保存。令牌只显示一次。

建议在 HA 里单独建一个用户给寓控用，这样在 HA 的日志里能分清是谁操作的。

## 外网访问和 HTTPS

在家里局域网用 `http://服务器IP:8099` 就够了。要从外网访问，建议放在反向代理后面并开启 HTTPS，同时在 `docker-compose.yml` 里打开 `TRUST_PROXY=1`，否则登录保护会把所有访问都当成来自代理本身。

反向代理必须支持 WebSocket，否则面板连不上。Nginx 示例：

```nginx
location / {
    proxy_pass http://127.0.0.1:8099;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 1d;
    client_max_body_size 200m;   # 上传 3D 模型和还原备份需要
}
```

群晖：「控制面板 → 登录门户 → 高级 → 反向代理服务器」，新建规则后在「自定义标头」里点「新增 → WebSocket」。

## 在手机和平板上像 App 一样用

用 Safari（iPhone、iPad）或 Chrome（安卓）打开面板，选「添加到主屏幕」。从主屏幕打开时没有浏览器地址栏，全屏显示。墙上的平板建议在「设置 → 高级功能」里开启屏保。

## 各项功能怎么设置

所有设置都在网页右上角的齿轮里：

- **显示配置**：背景（天气联动、自定义图片）、整页等比缩放、页面最大宽度、侧边栏位置和宽度、字体大小、显示方案。
- **面板定制**：楼层、户型素材库（上传 .glb 3D 模型或效果图）、图标素材库（上传 SVG 图标，开和关可以用不同图标）、侧边栏组件、浮动卡片、门铃与监控（实时画面方式、监控墙）、天气与空气（自动优先和风、彩云）、能耗（国家电网户号、自建电表）、内嵌页面。
- **设备监控**：常用设备、房间顺序与名称、设备改名与隐藏、场景按钮。
- **高级功能**：性能模式、调试信息、消息墙、屏保、地震预警、推送通知、自定义代码。
- **智能管家**：AI 模型、MCP 与小智接入点、Telegram 和企业微信机器人。
- **系统设置**：HA 连接、页面安全锁、语言（简体、繁體、English）、账号与家庭成员、登录保护、网络代理、备份与还原、检查更新。

## 忘记密码、被锁在外面

在服务器上运行这些命令（Docker 用户在前面加 `docker exec -it ha-deck`）：

```bash
node server.js users                            # 列出所有账号
node server.js reset-password 用户名 新密码      # 重置密码
node server.js add-admin 用户名 密码             # 新增管理员
node server.js unblock 192.168.1.23             # 解除某个地址的封禁
node server.js unblock all                      # 解除所有封禁
```

运行后重启服务：`docker compose restart`。

## 数据和备份

所有数据都在 `data` 目录里：

| 文件 | 内容 |
|---|---|
| `settings.json` | 服务端设置（HA 连接、AI、推送、地震预警等，含密钥） |
| `users.json` | 账号（密码经过加盐哈希） |
| `deck.json` | 面板设置和户型 |
| `models/` | 上传的 3D 模型 |
| `snapshots/` | 门铃抓拍 |
| `events.json` | 消息记录 |

每个 json 文件旁边都有一个 `.bak`，文件损坏时服务端会自动用它恢复。也可以在「系统设置 → 备份与还原」里下载完整备份。

## 升级

项目是用 `git clone` 下载的话，在项目目录里运行：

```bash
./update.sh
```

它会检查 GitHub 上有没有新代码，有的话先把 `data` 目录备份到 `backups/`（保留最近 5 份），再拉取代码、重新构建并确认服务正常启动。没有新代码时什么都不做。

| 命令 | 作用 |
|---|---|
| `./update.sh --check` | 只看有没有新版本和改了什么 |
| `./update.sh --force` | 没有新代码也重新构建 |
| `./update.sh --cron` | 每天凌晨 4:00 自动更新，日志在 `update.log` |
| `./update.sh --uncron` | 取消自动更新 |

私有仓库需要服务器记住 GitHub 访问令牌：先运行 `git config --global credential.helper store`，再手动 `git pull` 一次，用户名填 GitHub 用户名，密码填令牌。

国内服务器拉不到 Docker 镜像时，在项目目录建一个 `.env` 文件，`docker compose` 会自动读取：

```
NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine
NPM_REGISTRY=https://registry.npmmirror.com
```

面板的「系统设置 → 帮助与更新」可以检查新版本并显示更新内容。私有仓库在那里填上 GitHub 仓库名和访问令牌（只给这个仓库的 Contents 只读权限）。仓库没有发布 Release 时，按 `package.json` 里的版本号和 `CHANGELOG.md` 判断。

不想用脚本时手动更新：

```bash
git pull
docker compose up -d --build
```

`data` 目录不受影响。

## 安全说明

- HA 令牌、AI 密钥、推送 token 只保存在服务器的 `data/settings.json` 里，网页上只显示「已保存」。
- 家庭成员账号可以控制设备、查看监控和开门，但不能修改设置，也不能修改 HA 的配置或重启 HA。
- 通过智能管家、MCP 和机器人开门锁、解除安防默认是禁止的，需要管理员在「智能管家」里手动开启。
- 自定义脚本会在浏览器里运行，能以当前账号的权限控制设备。只使用你看得懂或来源可信的代码。
- 地震预警的烈度和到达时间是根据震级和距离估算的，仅供参考，以官方发布为准。

## 接口

| 地址 | 用途 |
|---|---|
| `GET /api/health` | 健康检查 |
| `POST /api/v1/mcp` | MCP（JSON-RPC 2.0），请求头 `Authorization: Bearer 密钥` |
| `GET/POST /api/wecom` | 企业微信应用回调 |
| `WS /api/ws` | 面板与 HA 的中转连接（需要登录） |
| `POST /api/camera/<实体>/hls`、`GET /api/hls/…` | 摄像头 HLS 视频流转发（需要登录） |

MCP 工具：`home_command`（一句中文指令）、`list_devices`、`get_state`、`control_device`、`activate_scene`。

## 第三方组件

- [three.js](https://threejs.org/)（MIT）
- [hls.js](https://github.com/video-dev/hls.js)（Apache-2.0）
- [Lucide](https://lucide.dev/) 图标（ISC，其中来自 Feather 的部分为 MIT；许可证全文在 `web/src/deck.html` 图标表上方）
- [OpenCC](https://github.com/BYVoid/OpenCC) / opencc-js（Apache-2.0，仅构建时使用）
- 地震预警数据来自 [Wolfx](https://wolfx.jp/) 和 USGS

## 版权

私有项目，版权所有，保留所有权利。未经作者许可，不得复制、分发或用于商业用途。上面列出的第三方组件按各自的许可证使用。
