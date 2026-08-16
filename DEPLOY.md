# 念头清理器 · 部署指南（EdgeOne Pages）

> 本文档面向任何需要把本项目发布到线上的人。
> 目标：GitHub 仓库 → EdgeOne Pages 自动部署 → 得到一个可以分享的公网链接。

## 一、整体链路

```
本地代码 ──git push──> GitHub 仓库 (thought-cleaner)
                          │  （EdgeOne Pages 监听 main 分支）
                          ▼
                   EdgeOne Pages 自动构建
                          │
                          ▼
                 公网访问链接 (*.edgeone.app)
```

每次向 GitHub 的 `main` 分支推送代码，EdgeOne Pages 都会自动重新构建并发布，无需手动操作。

## 二、首次接入 EdgeOne Pages（约 5 分钟）

### 第 1 步：注册 / 登录 EdgeOne Pages

打开 <https://pages.edgeone.ai>，使用腾讯云账号或 GitHub 账号登录。
新用户有免费额度，个人项目足够使用。

### 第 2 步：新建项目并关联 GitHub

1. 进入控制台，点击 **「新建项目」→「从 GitHub 部署」**。
2. 首次使用会跳转到 GitHub 授权页，选择 **「Only select repositories」**，
   只授权 `thought-cleaner` 这一个仓库（更安全），点击授权。
3. 回到 EdgeOne，在仓库列表中选中 `thought-cleaner`。

### 第 3 步：确认构建配置

本项目根目录已提供 `edgeone.json`，EdgeOne 会自动读取，无需手动填写：

| 配置项 | 当前值 | 说明 |
| --- | --- | --- |
| 构建命令 buildCommand | （空） | 纯静态前端，无需构建 |
| 输出目录 outputDirectory | `.` | 直接部署仓库根目录（index.html 所在处） |

仓库中的 `functions/` 目录会被 EdgeOne 自动识别为边缘函数：

| 函数文件 | 路由 | 作用 |
| --- | --- | --- |
| `functions/api/organize.js` | `POST /api/organize` | 调用 DeepSeek，把转写整理念头卡片 |
| `functions/api/transcribe.js` | `POST /api/transcribe` | 调用火山引擎 ASR，语音转文字 |

### 第 3.5 步：配置环境变量（必做，仅首次）

函数的 API 密钥从环境变量读取，**代码仓库里不存任何密钥**。在 EdgeOne 项目页：

**设置 → 环境变量**（或「函数」页的环境变量入口），添加两个变量：

| 变量名 | 值 |
| --- | --- |
| `DEEPSEEK_API_KEY` | 你的 DeepSeek API Key |
| `VOLCENGINE_ASR_API_KEY` | 你的火山引擎 ASR API Key |

> 安全提醒：不要把密钥写进任何会提交到 Git 的文件；本地调试请用 `server/` 目录的 `.env`（已 gitignore）。
> 若曾把密钥提交或发给过别人（包括被 GitHub 拦截记录），请到对应平台作废并重新生成。

> 若后续改回 Vite 等需要构建的工程，将 `edgeone.json` 改为：
> ```json
> {
>   "buildCommand": "npm install && npm run build",
>   "outputDirectory": "dist"
> }
> ```
> 改完随代码一起提交推送即可，EdgeOne 下次构建自动生效。

### 第 4 步：点击「部署」，等待首次发布

1. 点击 **「部署」**，EdgeOne 会拉取代码并发布。
2. 等待 1～2 分钟，状态变为 **「已部署 / Deployed」**。
3. 页面上会出现一个类似 `https://xxxx.edgeone.app` 的访问地址，
   复制它发给任何人即可打开 —— **这就是我们要的分享链接**。

### 第 5 步：验证自动部署

随便改一行文字（例如 `index.html` 里的标语），提交并推送：

```bash
git add index.html
git commit -m "chore: 验证自动部署"
git push
```

约 1 分钟后刷新线上链接，应能看到新内容。至此「推送即发布」的闭环打通。

## 三、常见问题

**Q：部署后页面 404？**
检查 `edgeone.json` 的 `outputDirectory` 是否指向了实际产出目录；当前静态版应为 `.`。

**Q：录音后提示“AI 服务尚未配置”？**
说明环境变量没生效：确认已在 EdgeOne 配置 `DEEPSEEK_API_KEY` / `VOLCENGINE_ASR_API_KEY`，并重新部署一次。

**Q：GitHub 授权后看不到仓库？**
到 GitHub → Settings → Applications → EdgeOne → Repository access，
把 `thought-cleaner` 加入授权范围。

**Q：想绑定自己的域名？**
EdgeOne Pages 项目页 → 「自定义域名」，按提示添加 CNAME 解析即可。

**Q：构建失败怎么排查？**
在 EdgeOne 项目页点击对应的部署记录，查看构建日志定位报错。
