# astock 源码搬运（2026-11-24 晚）

## 背景
- astock = 老大的「连板复盘」网站，GLM-5.3-Flash 在 chat.z.ai 沙盒里写的，GitHub 仓库 github.com/hyyLab/astock 一直推不上来（z.ai 服务器抽风）。
- 20:48 老大决定直接从 GLM 文件树手动下载文件，我负责接收整理。
- **接收目录：F:\astock-src**（20:48 已建好，含四个子文件夹）。
- 另有 F:\astock（之前 clone 的空仓库），推上来后在那里 git pull。

## 目标结构（GLM 文件树 → F:\astock-src）
| GLM 里的路径 | 放到 F:\astock-src 的哪里 |
|---|---|
| src/ 下所有文件 | src\ |
| prisma/ 下所有文件 | prisma\ |
| public/ 下所有文件 | public\ |
| scripts/ 下所有文件 | scripts\ |
| package.json、bun.lock | 根目录 |
| next.config.ts、tailwind.config.ts、postcss.config.mjs | 根目录 |
| components.json、eslint.config.mjs、instrumentation.ts、Caddyfile | 根目录 |
| worklog.md | 根目录（参考用） |
| download/、examples/、tests/ | 可不带（杂物/可选） |

## 老大下载时的注意点
- 浏览器右键「另存为」存不了沙盒文件，要用文件树里文件旁的下载图标。
- 分不清丢哪就全堆 F:\astock-src 根目录，我来整理。

## 状态
- [ ] 等老大下载文件进来
- [ ] 收到后核对结构、补齐缺的文件
- [ ] 齐了之后：装依赖（bun install）→ 配 .env（DATABASE_URL 等）→ prisma generate → 跑起来
- [ ] 21:00 闹钟（a46）再查一次 GitHub 推送，有推送就直接 git pull 更省事
