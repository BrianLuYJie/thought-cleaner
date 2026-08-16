# 念头清理器 (Thought Cleaner)

面向"白天被填满、晚上脑子停不下来"的职场人的夜间认知卸载产品：睡前用语音把念头倒出来，AI 结构化归位，30 秒放下练习，明日可找回。

```text
语音倾倒 → 念头归位 → 30 秒放下练习 → 明日可找回
```

## 线上体验

- 部署平台：EdgeOne Pages（推送 `main` 分支自动发布）
- AI 接口由 `functions/` 中的 EdgeOne Functions 代理，密钥只存在 EdgeOne 环境变量里，前端代码零密钥
- 部署步骤与说明见 [DEPLOY.md](./DEPLOY.md)

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `index.html` / `styles.css` / `app.js` | 前端页面（仓库根目录即静态部署目录） |
| `functions/` | EdgeOne Functions：`/api/organize`（DeepSeek 归位）、`/api/transcribe`（火山 ASR 转写） |
| `assets/` | 背景音乐等静态资源 |
| `server/` | 原 Node.js 服务端版本（本地运行用，不参与部署） |
| `docs/` | 产品文档：Brief、行为规格、评估方案、开放问题 |
| `evals/` | 标准评估用例 |
| `DECISIONS.md` | 关键决策记录 |
| `参考材料/` | Vibe Coding 实操手册副本 |

## 本地运行

```bash
# 静态版（与线上一致）
python3 -m http.server 5173

# 服务端版（API Key 留在本地，不暴露给浏览器）
cd server && cp .env.example .env  # 填入密钥
node server.mjs
```

## 部署

向 `main` 分支推送代码，EdgeOne Pages 自动构建并发布，无需手动操作。详见 [DEPLOY.md](./DEPLOY.md)。
