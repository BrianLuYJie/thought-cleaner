# 念头清理器 (Thought Cleaner)

面向职场人的夜间认知卸载产品：睡前用语音把心里的念头倒出来，AI 帮你结构化归位，然后安心放下，明日可找回。

## 当前状态

- ✅ 部署链路已打通（GitHub → EdgeOne Pages 自动发布）
- 🚧 产品功能开发中，当前为占位页面

## 目录说明

| 文件 | 作用 |
| --- | --- |
| `index.html` | 占位首页（后续替换为完整产品） |
| `edgeone.json` | EdgeOne Pages 部署配置（构建命令 / 输出目录） |
| `DEPLOY.md` | 部署指南：如何连接 GitHub 并完成首次发布 |

## 本地预览

```bash
# 任选一种方式启动静态服务
npx serve .
# 或
python3 -m http.server 5173
```

## 部署

详见 [DEPLOY.md](./DEPLOY.md)。简而言之：向 `main` 分支推送代码，EdgeOne Pages 自动构建并发布。
