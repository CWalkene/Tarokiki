# Tarokiki · By CWalkene

为独立歌手 **Tarokiki**（《鸣潮》《战双帕弥什》声乐演绎者、词曲创作者）打造的暖奶油杂志刊物风个人专题站。站点采用纯静态架构，零海外字体与第三方 CDN 依赖，绑定域名 `tarokiki.cn` 并通过 GitHub Pages 托管。

> **版权说明**：站内所有音乐、歌词、演出影像及视觉物料版权均归 Tarokiki 及原版权方所有。

---

## 站点栏目与功能

### 1. 开屏引导与视觉氛围
- **启动门页（`OpeningGate`）**：从根路径 `/` 访问时展示启动封面，点击进入后通过共享元素过渡动画平滑展开首页，并在同一次交互中起播背景电台；直接访问子路由（如 `/music`、`/live` 等）则会跳过门页直达对应内容。
- **双色系视觉切换**：日常栏目采用暖奶油粉紫梦境色系与星尘动效背景；进入「演出」页时切换为暗夜星海舞台氛围，并在支持 View Transitions / 胶囊扩散转场的环境下呈现沉浸式切页。

### 2. 五大页面
- **首页（`/`）**：杂志封面式排版，展示头像、手写座右铭、主打精选曲目试听及各栏目入口。
- **音乐 · 声乐档案（`/music`）**：支持按「全部作品」「飞行雪绒」「《鸣潮》」「《战双帕弥什》」分类筛选，每首曲目支持站内试听及跳转 Bilibili、QQ 音乐、网易云音乐等官方通道。
- **演出 · 现场档案（`/live`）**：围绕《鸣潮》“致予新世界”全球巡回演唱会整理巡演各站场馆、日期与现场录像链接；每次会话首次进入时自动切至主题曲《Brand New Sky》陪伴浏览。
- **画廊（`/gallery`）**：精选影像画册，支持点击放大灯箱预览、键盘方向键与触屏左右滑动切图。
- **关于（`/about`）**：记录个人简介、音乐履历、时间线里程碑及各大官方平台主页入口。

### 3. 全局背景电台（`RadioDock`）
- **跨页不断播**：顶层 `RadioProvider` 驱动原生音频播放，切换页面不中断。
- **完整播控**：右下角支持收起为声波气泡与展开为迷你播放条，点击打开歌单抽屉；支持顺序 / 随机 / 单曲循环切换、进度拖拽、音量调节与静音、错误自动跳曲及切回页面续播。

### 4. 菲比啾比桌宠（`PhoebePet`）
- 页面内可互动的悬浮桌宠，支持拖拽、抛掷物理反弹，在首页与关于页可栖息于头像框或页面文字元素上。
- 点击可随机播放语音彩蛋（`public/audio/phoebe/`）并呼出快捷操作菜单。

---

## 目录结构

```text
Tarokiki/
├── .github/workflows/deploy.yml   # 推送 main 分支后自动构建并发布至 GitHub Pages
├── music/                         # 原始音频源文件
├── public/                        # 静态资源（随构建原样输出）
│   ├── audio/                     # 站内播放的轻量 .mp3 音频及 phoebe/ 语音
│   ├── fonts/                     # 本地自托管展示衬线体与手写字体 (.woff2)
│   ├── images/                    # 头像、专辑封面、画廊与演出站点配图 (.webp)
│   ├── playlist.json              # 声乐档案曲目数据清单
│   ├── 404.html                   # SPA 子路由刷新防 404 重定向脚本
│   └── CNAME                      # 自定义域名配置 (tarokiki.cn)
├── scripts/                       # 内容维护辅助脚本
│   ├── sync-musics.py             # 音频转码为轻量 .mp3 并同步更新 public/playlist.json
│   ├── fetch-covers.py            # 拉取并转码官方专辑封面至 public/images/covers/
│   └── generate-assets.py         # 本地生成占位音频与配图素材
└── src/
    ├── components/                # 通用组件（导航布局、开屏门页、电台、桌宠、曲目卡片等）
    ├── context/                   # RadioContext 全局电台状态管理
    ├── data/siteData.ts           # 演出记录、画廊列表、个人履历与里程碑数据
    ├── pages/                     # HomePage / MusicPage / LivePage / GalleryPage / AboutPage
    ├── types/music.ts             # 曲目与站点数据类型定义
    └── utils/                     # 静态资源路径解析、桌宠语音与页面辅助工具
```

---

## 日常运营维护

- **更新演出、画廊与个人履历**：直接编辑 `src/data/siteData.ts`。
- **更新或新增曲目**：编辑 `public/playlist.json` 并将音频/封面放入 `public/audio/` 与 `public/images/covers/`，或利用 `scripts/sync-musics.py` 与 `scripts/fetch-covers.py` 批量处理。
- **本地预览**：运行 `npm run dev` 即可在本地查看效果；代码推送至 `main` 分支后由 GitHub Actions 自动完成构建与发布。
