# Tarokiki · By CWalkene

为独立歌手 **Tarokiki**（《鸣潮》《战双帕弥什》声乐演绎者、词曲创作者）打造的 **暖奶油杂志刊物风** 纯静态个人专题站，零外部对象存储、零海外字体/CDN 依赖，直接托管于 **GitHub Pages**。

> **版权说明**：站内所有音乐、歌词、演出影像及视觉物料版权均归 Tarokiki 及原版权方所有。

---

## 核心特色

- **杂志刊物式叙事体验（非传统流媒体音乐站）**
  - 以 Tarokiki 的声音故事、代表作语境、现场日程与镜头画册为核心，采用暖奶油粉紫梦境色系（`#fff7f2` / `#fceef2` / `#3d2a4d` / `#e8a4bd` / `#b89ac4` / `#b4d4e0` / `#e8c898`），搭配星尘、流星、纸飞机线稿、首字下沉与浮空胶囊导航；
  - 优先链接经核实的国内官方直达通道（Tarokiki Bilibili 空间、QQ 音乐与网易云音乐官方艺人页及单曲直链），同时兼容 YouTube / Spotify / Apple Music。
- **静默陪伴的全局背景电台（切页不断播）**
  - 原生 `new Audio()` + React Context 顶层挂载，`preload="metadata"` 按需加载；
  - 进站随机挑曲尝试播放；若被浏览器拦截（`NotAllowedError`），不弹遮罩，在首次任意手势交互时平滑淡入开播；
  - `requestAnimationFrame` 平滑音量淡入淡出（默认 `0.45`，开播 `550ms` 渐强，暂停/切歌 `400ms` 渐弱），内置 `2.5s` 错误自动跳曲、`online` 断网恢复与 `visibilitychange` 切回续播；
  - 双形态 UI：右下角默认安静收起为 4 条声波跳动拉手，展开显示跑马灯歌名 + 播放/下一首，点击歌名打开完整歌单抽屉，并与「声乐档案」「现场日程」双向联动。
- **国内直连零阻塞 & 路径全兼容**
  - 零 Google Fonts、海外 CDN、Unsplash 外链与海外 iframe；展示衬线体（Playfair Display）与手写体（Caveat）全部本地自托管于 `public/fonts/*.woff2`；
  - 所有静态资源路径统一通过 `src/utils/assets.ts` 的 `resolveAsset()` 经 `import.meta.env.BASE_URL` 解析，兼容根路径 `/` 与子路径 `/repo/`，配合 `public/404.html` 保证 SPA 刷新不 404。

---

## 本地开发与构建

```bash
# 安装依赖
npm install

# 本地开发预览
npm run dev

# 生产构建（默认根路径 '/'）
npm run build

# 如需构建子路径版本（例如仓库名 Tarokiki -> https://xxx.github.io/Tarokiki/）
# PowerShell:
$env:VITE_BASE_PATH="/Tarokiki/"; npm run build
```

---

## 如何压缩和添加新歌 / 替换真实照片

GitHub Pages 推荐保持仓库轻量化：音频转为 **96~128kbps 立体声 `.mp3`**（或截取 30~60 秒副歌试听片段），封面与画廊照片统一压为 **`.webp`**。

### 1. 压缩音频为轻量 `.mp3`（FFmpeg）

```bash
# 压缩完整音频（推荐 112kbps）
ffmpeg -i input.flac -codec:a libmp3lame -b:a 112k -ar 44100 -ac 2 public/audio/my-song.mp3

# 截取 45 秒副歌精华片段并自动添加首尾 1.5s 淡入淡出
ffmpeg -ss 00:00:55 -t 45 -i input.flac -af "afade=t=in:st=0:d=1.5,afade=t=out:st=43.5:d=1.5" -codec:a libmp3lame -b:a 112k -ar 44100 public/audio/my-song.mp3
```

### 2. 压缩封面与画廊照片为 `.webp`

```bash
# 专辑封面（最大边 520px）
ffmpeg -i cover.png -vf "scale='min(520,iw)':'min(520,ih)':force_original_aspect_ratio=decrease" -c:v libwebp -quality 82 public/images/covers/my-song.webp

# 画廊照片（直接替换 public/images/gallery/frame-01.webp ~ frame-06.webp）
ffmpeg -i photo.jpg -vf "scale='min(1200,iw)':-2" -c:v libwebp -quality 82 public/images/gallery/frame-01.webp
```

### 3. 在 `public/playlist.json` 中新增或修改曲目

在 `public/playlist.json` 数组顶部插入新曲（按发行时间倒序，并更新 `orderLabel` 如 `"01"`）：

```json
{
  "id": "my-song",
  "orderLabel": "01",
  "title": "新曲名",
  "subtitle": "English Subtitle",
  "artist": "Tarokiki",
  "collaborators": "合作者（可选）",
  "album": "所属专辑或版本",
  "contextLine": "《鸣潮》版本 角色主题曲",
  "roleTag": "关联角色 / 剧情标签",
  "category": "鸣潮 OST",
  "categoryKey": "wuthering-waves",
  "releaseDate": "2026-06",
  "duration": 45,
  "description": "一句话听感与背景记录。",
  "featured": false,
  "cover": "images/covers/my-song.webp",
  "audio": "audio/my-song.mp3",
  "links": {
    "bilibili": "https://www.bilibili.com/video/...",
    "qqmusic": "https://y.qq.com/n/ryqq/songDetail/...",
    "netease": "https://music.163.com/#/song?id=..."
  }
}
```

> 替换现有占位音频时，只需将压缩好的 `.mp3` 覆盖 `public/audio/<id>.mp3`，并同步更新 `public/playlist.json` 中的 `duration` 秒数即可。

---

## 部署到 GitHub Pages

1. 将仓库推送到 GitHub（默认分支 `main`）；
2. 在仓库 **Settings → Pages → Build and deployment** 中将 Source 设为 **GitHub Actions**；
3. 推送 `main` 后，`.github/workflows/deploy.yml` 会自动构建并发布至根路径 `/`；
4. 若未来改为子路径仓库（如 `xxx.github.io/Tarokiki/`），只需把 `.github/workflows/deploy.yml` 中的 `VITE_BASE_PATH` 改为 `'/Tarokiki/'` 即可。
