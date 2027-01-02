# Tarokiki 站依赖梳理与分层解耦设计

- **日期**：2027-01-03
- **状态**：待审阅确认
- **范围**：全仓前后端模块分层、`shared/` 边界拆分、`src/` 目录重构、具体越界耦合消除与自动化依赖守卫

---

## 1. 背景与目标

### 1.1 现状诊断

对仓库现有 159 个源码文件（`src/`、`shared/`、`edge-functions/`、`worker/`）进行静态依赖分析后，整体没有静态循环依赖，`edge-functions/api/*` 与 `worker/index.js` 也保持了薄适配层，但存在 5 处明显架构债务：

1. **`shared/` 混装前后端运行时代码且已发生泄漏**：`src/utils/adminApi.ts` 为复用纯函数 `cleanWord`/`matchBannedWords` 导入了 `shared/bannedWords.js`，而后者顶层导入了服务端数据库客户端 `shared/supabaseClient.js`；`vite.config.ts` 为复用两个常量/校验函数导入了服务端处理器 `shared/nyPresenceApi.js`。
2. **`src/utils/`（36 文件）沦为混合抽屉并存在反向依赖**：同一目录下混装了底层原语、React 外部状态源、API 客户端、音频子系统、游戏纯引擎以及路由懒加载编排（`src/utils/routePreload.ts` 动态反向依赖全部 14 个页面和 `NewYearStarfield`）。
3. **小游戏排行榜横向耦合**：`pinballLeaderboard.ts` 与 `sweeperLeaderboard.ts` 直接依赖 `mergeLeaderboard.ts`（共用玩家昵称存储键与公共类型）；`components/pinball/usePinballLeaderboard.ts` 跨目录依赖 `components/merge/useMergeLeaderboard.ts`。
4. **`src/components/` 顶层平铺过重**：29 个顶层组件中 19 个为单页/单功能私有组件，与全站壳层、跨页 UI 原语混放；单个特性代码被拆散在 `pages/`、`components/`、`components/<sub/>`、`utils/`、`data/`、`hooks/` 多处。
5. **全局主包硬依赖白噪音子系统**：`radioController.ts`、`Layout.tsx`、`LivePage.tsx` 直接导入 `ambientNoiseAudio.ts`（仅为了检查其播放状态或互斥暂停），把本可懒加载的白噪音音频引擎拉进了全局主 bundle。

### 1.2 目标、非目标与反目标

- **目标（Goals）**：
  - 建立清晰的**单向依赖分层架构**，让目录结构直接表达模块边界与运行时归属。
  - 彻底隔绝前端（`src/`、`vite.config.ts`）与服务端数据库/API 处理层（`shared/server/`）。
  - 消除全部已知的反向依赖与跨特性横向依赖，并将白噪音引擎从主包解耦。
  - 落地零外部依赖的静态依赖边界检查脚本（`npm run check:deps`），防止架构随后续迭代退化。
  - 保持所有运行时行为、路由、样式、音频链路、EdgeOne/Worker/Vite 构建及备份脚本 100% 兼容。
- **非目标（Non-Goals）**：
  - 不重写或拆解超千行模块内部算法（如 `radioController.ts`、`shared/adminApi.js`、`pinballGame.ts`、`mergeGame.ts`、`NewYearCountdownTool.tsx`、`AdminLeaderboardTab.tsx`）。
  - 不把三个小游戏排行榜弹窗合并为泛型组件（保持各自文案、展示与交互细节独立稳定）。
  - 不引入新的运行时依赖或第三方架构检查工具，不引入 TypeScript 路径别名（继续沿用标准相对路径）。
  - 不改动 `src/styles/*.css` 的路径与加载顺序，不改动数据库 Schema、API URL 或 `localStorage` 键名。
- **反目标（Anti-Goals）**：
  - 不造“为了分层而分层”的空壳包装、冗余 barrel（`index.ts`）或抽象工厂，避免影响 Vite tree-shaking 与代码跳转可读性。
  - 不保留 `src/utils/` 或旧路径的过渡性 re-export 垫片，一次性完成全量引用迁移，避免两套路径长期并存。

---

## 2. 方案对比与选型

| 方案 | 核心做法 | 权衡 | 结论 |
| --- | --- | --- | --- |
| **方案 A：最小侵入止血** | 保留全部现有目录，只拆 `bannedWords.js`、移出 `routePreload.ts`、上提排行榜共享类型、解耦白噪音 | 改动面最小，但 `src/utils/`、`src/components/`、`shared/` 的结构性混杂未解决，后续仍会继续腐化 | 放弃 |
| **方案 B：清晰四层架构 + 特性内聚 + 依赖守卫** | 拆分 `shared/{domain,server}`；拆解 `src/utils/` 为 `lib`/`audio`/`services`/`app`；收拢 `components/{shell,ui}` 与 `features/*`；新增 `check:deps` 守卫；不重写稳定业务算法 | 集中迁移一次文件与 import 路径，无业务逻辑重写风险，目录即架构且可机械防回退 | **采用** |
| **方案 C：方案 B + 同步拆解超千行大文件** | 在方案 B 基础上重写并拆分电台状态机、管理后台 API、物理引擎和三大排行榜 UI | 单文件更小，但缺乏端到端测试兜底，移动端音频/物理/后台回归风险过高 | 放弃（留待按需演进） |

---

## 3. 目标架构与分层规则

### 3.1 总体依赖拓扑（严格 DAG，禁止反向与循环）

```text
  edge-functions/api/* ─┐
  worker/index.js ──────┼─▶ shared/server/* ──┐
  scripts/backup-*.mjs ─┘                     ▼
                                        shared/domain/*
                                              ▲
  vite.config.ts ─────────────────────────────┤
                                              │
  src/main.tsx ─▶ src/App.tsx ─▶ src/app/*    │
                      │             │         │
                      ▼             ▼         │
                  src/pages/* ────────────────┤
                      │                       │
                      ▼                       │
               src/features/<name>/* ─────────┤  (禁止 features/A ─▶ features/B)
                      │                       │
                      ▼                       │
            src/components/{shell,ui}/* ──────┤
                      │                       │
                      ▼                       │
       src/context/*  |  src/services/*  |  src/hooks/*
                      │                       │
                      ▼                       │
                 src/audio/* ─────────────────┘
                      │
                      ▼
       src/lib/*  |  src/data/*  |  src/i18n/*  |  src/types/*  |  src/styles/*
```

### 3.2 允许依赖矩阵（由 `scripts/check-deps.mjs` 强制校验）

| 源层级 | 允许依赖的目标层级 | 明确禁止 |
| --- | --- | --- |
| `shared/domain` | `shared/domain` | `shared/server`、`src/*` |
| `shared/server` | `shared/server`、`shared/domain` | `src/*` |
| `edge-functions`、`worker` | `shared/server`、`shared/domain` | `src/*` |
| `vite.config.ts` | `shared/domain` | `shared/server`、`src/*` |
| `src/types` | `src/types` | 其他全部层级 |
| `src/styles` | `src/styles` | 其他全部层级 |
| `src/i18n` | `src/i18n`、`src/types` | 任何上层与 `shared/*` |
| `src/lib` | `src/lib`、`src/types`、`shared/domain` | `audio`/`services`/`hooks`/`context`/`components`/`features`/`pages`/`app`/`shared/server` |
| `src/data` | `src/data`、`src/lib`、`src/i18n`、`src/types` | 任何上层与 `shared/server` |
| `src/audio` | `src/audio`、`src/lib`、`src/types`、`src/assets` | `services`/`hooks`/`context`/`components`/`features`/`pages`/`app`/`shared/server` |
| `src/hooks` | `src/hooks`、`src/lib`、`src/types`、`shared/domain` | `components`/`features`/`pages`/`app`/`shared/server` |
| `src/services` | `src/services`、`src/audio`、`src/lib`、`src/i18n`、`src/types`、`shared/domain` | `context`/`components`/`features`/`pages`/`app`/`shared/server` |
| `src/context` | `src/context`、`src/services`、`src/audio`、`src/hooks`、`src/lib`、`src/i18n`、`src/types`、`shared/domain` | `components`/`features`/`pages`/`app`/`shared/server` |
| `src/components/ui` | `src/components/ui`、`src/context`、`src/services`、`src/hooks`、`src/audio`、`src/lib`、`src/i18n`、`src/styles`、`src/types`、`shared/domain` | `components/shell`/`features`/`pages`/`app`/`shared/server` |
| `src/components/shell` | `src/components/shell`、`src/components/ui`、`src/context`、`src/services`、`src/hooks`、`src/audio`、`src/data`、`src/lib`、`src/i18n`、`src/styles`、`src/types`、`shared/domain` | `features`/`pages`/`app`/`shared/server` |
| `src/features/<X>` | **同特性 `src/features/<X>`**、`src/components/{shell,ui}`、`src/context`、`src/services`、`src/hooks`、`src/audio`、`src/data`、`src/lib`、`src/i18n`、`src/styles`、`src/types`、`shared/domain` | **`src/features/<Y>`（`Y !== X`）**、`pages`、`app`、`shared/server` |
| `src/pages` | `src/pages`、`src/features/*`、`src/components/{shell,ui}`、`src/context`、`src/services`、`src/hooks`、`src/audio`、`src/data`、`src/lib`、`src/i18n`、`src/styles`、`src/types`、`shared/domain` | `app`、`shared/server` |
| `src/app`、`src/App.tsx`、`src/main.tsx` | 全部 `src/*` 与 `shared/domain` | `shared/server` |

> **说明**：`src/services/` 内部允许单向组合（如 `adminApi` 依赖 `adminSession` 和 `siteConfig`，`siteConfig` 依赖 `holidays`），且受全局“0 循环依赖”校验兜底。`src/audio/` 中 `audioFocus.ts` 仅做轻量回调注册，`radioController.ts`、`Layout.tsx`、`LivePage.tsx` 依赖 `audioFocus.ts` 而不依赖 `ambientNoiseAudio.ts`。

---

## 4. 关键解耦机制设计

### 4.1 拆分 `shared/`：斩断前后端运行时泄漏

1. **拆分 `shared/bannedWords.js`**：
   - `shared/domain/bannedWords.js` + `shared/domain/bannedWords.d.ts`：保留纯函数 `cleanWord`、`mapBannedWordRow`、`matchBannedWords`，仅依赖 `./playerNameGuard.js`。
   - `shared/server/bannedWordsStore.js`：保留数据库分页拉取与内存缓存 `fetchAllBannedWords`、`fetchAllBannedWordsCached`、`invalidateBannedWordsCache`，依赖 `../domain/bannedWords.js` 与 `./supabaseClient.js`。
2. **拆分 `shared/nyPresenceApi.js` 中的同构协议**：
   - `shared/domain/nyPresenceProtocol.js` + `shared/domain/nyPresenceProtocol.d.ts`：导出 `PRESENCE_TTL_SECONDS` 与 `isValidPresenceClientId`。
   - `shared/server/nyPresenceApi.js`：从 `../domain/nyPresenceProtocol.js` 导入并按需 re-export，保留原 `handleNyPresenceRequest` 逻辑不变。
   - `vite.config.ts` 改从 `./shared/domain/nyPresenceProtocol.js` 与 `./shared/domain/serverTime.js` 导入，彻底脱离服务端代码。
3. **其余 `shared/` 归位**：
   - `shared/domain/`：`playerNameGuard.js(.d.ts)`、`siteConfig.js(.d.ts)`、`serverTime.js(.d.ts)`、`bannedWords.js(.d.ts)`、`nyPresenceProtocol.js(.d.ts)`。
   - `shared/server/`：`supabaseClient.js`、`bannedWordsStore.js`、`serverWordFilter.js`、`siteConfigApi.js`、`nyPresenceApi.js`、`leaderboardApiShared.js`、`mergeLeaderboardApi.js`、`pinballLeaderboardApi.js`、`sweeperLeaderboardApi.js`、`adminApi.js`、`dbBackup.js`。
   - 同步更新 `edge-functions/api/*.js`、`worker/index.js`、`scripts/backup-edgeone-to-supabase.mjs` 的导入路径。

### 4.2 路由预加载依赖倒置：消除 `utils -> pages` 反向依赖

- **`src/lib/routePreloader.ts`**（底层契约，约 35 行，零页面/React 依赖）：
  - 维护可注册的预加载适配器（`registerRoutePreloader({ isReady, preload })`）。
  - 对外暴露 `isRouteReady(path: string): boolean`、`preloadRoute(path: string): Promise<void>`、`preloadNonLiveRoutes(): void`。未注册时安全回退（`isRouteReady` 返回 `true`，`preloadRoute` 返回 `Promise.resolve()`）。
- **`src/components/shell/newYearStarfieldLoader.ts`**（约 30 行）：
  - 封装 `NewYearStarfield` 的 `createPreloadableComponent`（复用同一模式），导出 `NewYearStarfield` 组件、`preloadNewYearStarfield`、`isNewYearStarfieldReady`。
  - `DreamyBackdrop.tsx` 直接引用同目录 `newYearStarfieldLoader.ts`，不再反向导入 `app/routePreload.ts`。
- **`src/app/routePreload.ts`**：
  - 负责全部 14 个路由页面的懒加载定义与导出（供 `src/App.tsx` 使用）。
  - 模块加载时自动调用 `registerRoutePreloader(...)`，将 `ROUTE_ENTRIES` 与 `newYearStarfieldLoader` 绑定到 `src/lib/routePreloader.ts`。
  - `Layout.tsx`、`HomePage.tsx`、`ToolsPage.tsx` 均从 `src/lib/routePreloader.ts` 调用预加载函数，彻底消除下层到 `app/` 或 `pages/` 的反向依赖。

### 4.3 音频互斥协调：解耦电台/布局与白噪音引擎

- **`src/audio/audioFocus.ts`**（约 35 行，零外部依赖）：
  - 定义 `ExclusiveAudioOwner = 'radio' | 'ambient-noise'`。
  - 提供：
    - `registerExclusiveAudio(owner, { isPlaying, stop }): () => void`
    - `hasActiveExclusiveAudio(excludeOwner?): boolean`
    - `stopOtherExclusiveAudio(exceptOwner): void`
- **接入点（行为与现状 100% 等价）**：
  - `src/audio/ambientNoiseAudio.ts`：模块实例化时向 `audioFocus` 注册 `'ambient-noise'` 的 `isPlaying` 与 `pause`。
  - `src/context/radio/radioController.ts`：移除 `import { ambientNoiseEngine }`；开播状态由 `false → true` 时调用 `stopOtherExclusiveAudio('radio')`。
  - `src/components/shell/Layout.tsx` 与 `src/pages/LivePage.tsx`：移除 `import { ambientNoiseEngine }`；原 `!ambientNoiseEngine.isPlaying()` 改为 `!hasActiveExclusiveAudio('radio')`。
- **附带收益**：`ambientNoiseAudio.ts` 不再随全局壳层打进首屏主 bundle，仅在访问白噪音页面时按需加载。

### 4.4 排行榜共享契约下沉：消除三大游戏横向耦合

- **`src/services/leaderboard/shared.ts`**（由原 `src/utils/leaderboardShared.ts` 演进）：
  - 收拢三个排行榜共用的基础设施：
    - 统一玩家昵称持久化：`SHARED_PLAYER_NAME_STORAGE_KEY = 'tarokiki-merge-player-name-v1'`（**保持原 localStorage 键名不变，不丢失存量玩家昵称**）、`loadSharedPlayerName()`、`saveSharedPlayerName()`。
    - 公共类型：`LeaderboardEntry`、`PlayerStanding`、`DevLeaderboardMode`、`ScoreSubmitState`、`LeaderboardViewStatus`、`LeaderboardNameErrorMessages`。
    - 公共 DEV 模式读写工厂：`createDevLeaderboardModeStore(storageKey)`（分别供 `merge`、`pinball`、`sweeper` 使用原有各自键名，行为保持不变）。
    - 原有 `MAX_EXACT_RANK`、排名格式化、行样式/玩家标签解析、远程昵称校验、JSON 解析工具全部保留。
- **解耦结果**：
  - `src/features/pinball/pinballLeaderboard.ts` 与 `src/features/sweeper/sweeperLeaderboard.ts` 不再导入 `features/merge/*`。
  - `src/features/pinball/usePinballLeaderboard.ts` 从 `src/services/leaderboard/shared.ts` 导入 `ScoreSubmitState`，不再导入 `features/merge/useMergeLeaderboard.ts`。

### 4.5 热敏小票视觉与导出下沉：消除跨特性依赖

- **`src/lib/receiptCanvas.ts`**（从原 `src/utils/receiptGenerator.ts` 拆出）：
  - 保留通用视觉模型与 Canvas PNG 导出：`RECEIPT_COLORS`、`ReceiptMode`、`ReceiptData`、`buildBarcodeBars`、`exportReceiptAsPng`（纯 Canvas/DOM 逻辑，无业务生成器依赖）。
- **`src/features/receipt-printer/receiptGenerator.ts`**：
  - 仅保留小票机业务生成函数（`generateReceipt` 等文案/配置构造），类型从 `src/lib/receiptCanvas.ts` 导入并按需导出。
- **`src/components/ui/ReceiptSheet.tsx`** 与 **`src/features/new-year/NewYearShowTicketModal.tsx`**：
  - 均直接依赖 `src/lib/receiptCanvas.ts` 与 `src/audio/receiptPrinterAudio.ts`，彻底切断 `new-year` 对 `receipt-printer` 的特性间依赖。

---

## 5. 全仓文件归属映射表

### 5.1 `shared/` 目录迁移

| 原路径 | 目标路径 | 备注 |
| --- | --- | --- |
| `shared/playerNameGuard.js(.d.ts)` | `shared/domain/playerNameGuard.js(.d.ts)` | 原样迁移 |
| `shared/siteConfig.js(.d.ts)` | `shared/domain/siteConfig.js(.d.ts)` | 原样迁移 |
| `shared/serverTime.js(.d.ts)` | `shared/domain/serverTime.js(.d.ts)` | 原样迁移 |
| `shared/bannedWords.js(.d.ts)` | 拆分为 `shared/domain/bannedWords.js(.d.ts)` + `shared/server/bannedWordsStore.js` | 纯规则进 domain，DB 查询与缓存进 server |
| `shared/nyPresenceApi.js(.d.ts)` | 拆分为 `shared/domain/nyPresenceProtocol.js(.d.ts)` + `shared/server/nyPresenceApi.js` | 常量与 ID 校验进 domain，API 处理进 server |
| `shared/supabaseClient.js` | `shared/server/supabaseClient.js` | 原样迁移 |
| `shared/serverWordFilter.js` | `shared/server/serverWordFilter.js` | 更新内部 import |
| `shared/siteConfigApi.js` | `shared/server/siteConfigApi.js` | 更新内部 import |
| `shared/leaderboardApiShared.js` | `shared/server/leaderboardApiShared.js` | 更新内部 import |
| `shared/mergeLeaderboardApi.js` | `shared/server/mergeLeaderboardApi.js` | 更新内部 import |
| `shared/pinballLeaderboardApi.js` | `shared/server/pinballLeaderboardApi.js` | 更新内部 import |
| `shared/sweeperLeaderboardApi.js` | `shared/server/sweeperLeaderboardApi.js` | 更新内部 import |
| `shared/adminApi.js` | `shared/server/adminApi.js` | 更新内部 import |
| `shared/dbBackup.js` | `shared/server/dbBackup.js` | 更新内部 import |

### 5.2 `src/utils/` 拆解映射（完成后移除 `src/utils/`）

| 原路径 | 目标路径 | 目标层 |
| --- | --- | --- |
| `src/utils/routePreload.ts` | `src/app/routePreload.ts` + 新增 `src/lib/routePreloader.ts` | `app` + `lib` |
| `src/utils/assets.ts` | `src/lib/assets.ts` | `lib` |
| `src/utils/http.ts` | `src/lib/http.ts` | `lib` |
| `src/utils/random.ts` | `src/lib/random.ts` | `lib` |
| `src/utils/idle.ts` | `src/lib/idle.ts` | `lib` |
| `src/utils/viewport.ts` | `src/lib/viewport.ts` | `lib` |
| `src/utils/scroll.ts` | `src/lib/scroll.ts` | `lib` |
| `src/utils/balancedWrap.ts` | `src/lib/balancedWrap.ts` | `lib` |
| `src/utils/routeTheme.ts` | `src/lib/routeTheme.ts` | `lib` |
| `src/utils/concertBackdrop.ts` | `src/lib/concertBackdrop.ts` | `lib` |
| `src/utils/textPlatforms.ts` | `src/lib/textPlatforms.ts` | `lib` |
| `src/utils/sharedAudio.ts` | `src/audio/sharedAudio.ts` | `audio` |
| `src/utils/audioCompat.ts` | `src/audio/audioCompat.ts` | `audio` |
| （新增） | `src/audio/audioFocus.ts` | `audio` |
| `src/utils/phoebeVoice.ts` | `src/audio/phoebeVoice.ts` | `audio` |
| `src/utils/ambientNoiseAudio.ts` | `src/audio/ambientNoiseAudio.ts` | `audio` |
| `src/utils/mergeAudio.ts` | `src/audio/mergeAudio.ts` | `audio` |
| `src/utils/phoebeSweeperAudio.ts` | `src/audio/phoebeSweeperAudio.ts` | `audio` |
| `src/utils/answersBookAudio.ts` | `src/audio/answersBookAudio.ts` | `audio` |
| `src/utils/receiptPrinterAudio.ts` | `src/audio/receiptPrinterAudio.ts` | `audio` |
| `src/utils/fireworkAudio.ts` | `src/audio/fireworkAudio.ts` | `audio` |
| `src/utils/siteConfig.ts` | `src/services/siteConfig.ts` | `services` |
| `src/utils/adminSession.ts` | `src/services/adminSession.ts` | `services` |
| `src/utils/adminApi.ts` | `src/services/adminApi.ts` | `services` |
| `src/utils/holidays.ts` | `src/services/holidays.ts` | `services` |
| `src/utils/siteTelemetry.ts` | `src/services/siteTelemetry.ts` | `services` |
| `src/utils/pomodoroTimer.ts` | `src/services/pomodoroTimer.ts` | `services` |
| `src/utils/networkClock.ts` | `src/services/networkClock.ts` | `services` |
| `src/utils/leaderboardShared.ts` | `src/services/leaderboard/shared.ts` | `services` |
| `src/utils/mergeGame.ts` | `src/features/merge/mergeGame.ts` | `features/merge` |
| `src/utils/mergeLeaderboard.ts` | `src/features/merge/mergeLeaderboard.ts` | `features/merge` |
| `src/utils/pinballGame.ts` | `src/features/pinball/pinballGame.ts` | `features/pinball` |
| `src/utils/pinballLeaderboard.ts` | `src/features/pinball/pinballLeaderboard.ts` | `features/pinball` |
| `src/utils/phoebeSweeper.ts` | `src/features/sweeper/phoebeSweeper.ts` | `features/sweeper` |
| `src/utils/sweeperLeaderboard.ts` | `src/features/sweeper/sweeperLeaderboard.ts` | `features/sweeper` |
| `src/utils/radixConverter.ts` | `src/features/radix-lab/radixConverter.ts` | `features/radix-lab` |
| `src/utils/receiptGenerator.ts` | 拆为 `src/lib/receiptCanvas.ts` + `src/features/receipt-printer/receiptGenerator.ts` | `lib` + `features/receipt-printer` |

### 5.3 `src/components/`、`src/data/`、`src/hooks/` 归属映射

| 原路径 | 目标路径 | 归属说明 |
| --- | --- | --- |
| `src/components/Layout.tsx` | `src/components/shell/Layout.tsx` | 全站壳层 |
| `src/components/OpeningGate.tsx` | `src/components/shell/OpeningGate.tsx` | 全站开屏门页 |
| `src/components/RadioDock.tsx` | `src/components/shell/RadioDock.tsx` | 全局电台悬浮条 |
| `src/components/DreamyBackdrop.tsx` | `src/components/shell/DreamyBackdrop.tsx` | 全站动态背景 |
| `src/components/NewYearStarfield.tsx` | `src/components/shell/NewYearStarfield.tsx`（配 `newYearStarfieldLoader.ts`） | 暗夜主题背景层 |
| `src/components/PomodoroTabSync.tsx` | `src/components/shell/PomodoroTabSync.tsx` | 全局标题同步 |
| `src/components/SiteAnnouncementBanner.tsx` | `src/components/shell/SiteAnnouncementBanner.tsx` | 全站公告条 |
| `src/components/SiteLockdownScreen.tsx` | `src/components/shell/SiteLockdownScreen.tsx` | 全站维护锁屏 |
| `src/components/ToolMaintenanceScreen.tsx` | `src/components/shell/ToolMaintenanceScreen.tsx` | 工具维护占位屏 |
| `src/components/SnowEffect.tsx` | `src/components/shell/SnowEffect.tsx` | 节庆全局飘雪 |
| `src/components/SnowCap.tsx` | `src/components/shell/SnowCap.tsx` | 节庆顶栏积雪 |
| `src/components/SantaHat.tsx` | `src/components/shell/SantaHat.tsx` | 节庆装饰 |
| `src/components/ErrorBoundary.tsx` | `src/components/shell/ErrorBoundary.tsx` | 路由级错误边界 |
| `src/components/EditorialOrnaments.tsx` | `src/components/ui/EditorialOrnaments.tsx` | 跨页杂志风装饰原语 |
| `src/components/LanguageToggle.tsx` | `src/components/ui/LanguageToggle.tsx` | 跨页语言切换 |
| `src/components/PlatformBadges.tsx` | `src/components/ui/PlatformBadges.tsx` | 跨页平台徽章 |
| `src/components/LeaderboardPlayerTagBadge.tsx` | `src/components/ui/LeaderboardPlayerTagBadge.tsx` | 跨页榜单玩家标签 |
| `src/components/ReceiptSheet.tsx` | `src/components/ui/ReceiptSheet.tsx` | 跨页热敏小票展示组件 |
| `src/components/admin/*` | `src/features/admin/*` | 后台管理特性 |
| `src/components/merge/*` + `MergeLeaderboardModal.tsx` | `src/features/merge/*` | 合成芋圆子特性 |
| `src/components/pinball/*` + `PinballLeaderboardModal.tsx` | `src/features/pinball/*` | 菲比弹球特性 |
| `src/components/sweeper/*` + `SweeperLeaderboardModal.tsx` | `src/features/sweeper/*` | 菲比扫雷特性 |
| `src/components/PhoebePet.tsx` + `src/components/phoebe/*` | `src/features/phoebe/*` | 菲比啾比桌宠特性 |
| `src/components/NewYearCountdownTool.tsx`、`NewYearShowTicketModal.tsx`、`FireworksCanvas.tsx`、`fireworks/*` + `hooks/useNewYearPresence.ts` + `data/paperPlaneFireworkPattern.ts` + `data/phoebeFireworkPattern.ts` | `src/features/new-year/*`（烟花引擎子目录保持 `src/features/new-year/fireworks/*`） | 跨年倒计时与烟花特性 |
| `src/components/BookPageCurl.tsx` + `src/data/answersBookData.ts` | `src/features/answers-book/*` | 答案之书特性 |
| `src/components/AmbientBackdrop.tsx` | `src/features/ambient-noise/AmbientBackdrop.tsx` | 白噪音特性 |
| `src/components/TrackCard.tsx` | `src/features/music/TrackCard.tsx` | 音乐页单曲卡片 |
| `src/components/ToolCardBackdrop.tsx` | `src/features/tools/ToolCardBackdrop.tsx` | 工具索引页卡片背景 |

### 5.4 保持原位不变的目录与文件

- `src/main.tsx`、`src/App.tsx`、`src/index.css`、`src/vite-env.d.ts`
- `src/pages/*`（全部 15 个路由页面文件，仅更新 import 路径）
- `src/context/*`（`LocaleContext.tsx`、`RadioContext.tsx`、`radio/*`，仅更新 import 与 `audioFocus` 接入）
- `src/data/siteData.ts`
- `src/hooks/useOverlay.ts`
- `src/i18n/*`、`src/types/*`、`src/styles/*`、`src/assets/*`
- `edge-functions/api/*`、`worker/index.js`、`scripts/backup-edgeone-to-supabase.mjs`、`vite.config.ts`（均保留原路径，仅更新指向 `shared/domain/*` 或 `shared/server/*` 的 import）

---

## 6. 自动化依赖守卫与验收标准

### 6.1 依赖守卫脚本 `scripts/check-deps.mjs`

在 `package.json` 新增 `"check:deps": "node scripts/check-deps.mjs"`，零第三方依赖，每次改动后执行并校验：

1. **导入完整性**：所有源码（`src/`、`shared/`、`edge-functions/`、`worker/`、`vite.config.ts`、`scripts/backup-edgeone-to-supabase.mjs`）中的相对静态 `import`/`export from` 与动态 `import()` 均能解析到存在的文件。
2. **零循环依赖**：使用 Tarjan SCC 检测全仓静态依赖图，发现任何 `SCC > 1` 即失败。
3. **分层白名单**：逐边校验第 3.2 节的允许依赖矩阵（特别确保 `src/` 与 `vite.config.ts` 零引用 `shared/server/`，且无跨特性 `features/A -> features/B` 引用）。
4. **遗留检查**：确认 `src/utils/` 已不存在（防止新文件误放回旧目录）。

### 6.2 验收标准

- `npm run check:deps` 退出码 `0`（0 违规、0 循环、0 未解析导入）。
- `npm run build`（含 `tsc -b && vite build`）退出码 `0`，无新增类型或打包告警；验证产出的主入口 chunk 不再包含 `ambientNoiseAudio` 模块。
- `node --check` 校验全部 `shared/domain/*.js`、`shared/server/*.js`、`edge-functions/api/*.js`、`worker/index.js`、`scripts/backup-edgeone-to-supabase.mjs` 语法与模块导入可正常加载（使用 Node ESM 静态检查或干跑加载）。
- 同步更新本地 `AGENTS.md` 中的目录结构与关键路径说明（不将其提交到 Git）。

---

## 7. 留给实施阶段的细节决策

- 文件迁移的拆分批次与提交粒度（建议按「`shared/` 拆分 → `src/lib` & `src/audio` & `src/services` → `src/components` & `src/features` & `src/app` → `check-deps` 守卫与文档」分步验证）。
- `scripts/check-deps.mjs` 的具体正则/注释过滤实现（需忽略块注释与行注释中的伪 import 语句，并支持 `.css` 与 `.mp3` 资源后缀跳过）。
- `src/app/routePreload.ts` 中 `NewYearStarfield` 与 `/tools/new-year-2027` 联合预热的调用细节。
