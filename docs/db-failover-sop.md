# 数据库故障切换与回迁 SOP（EdgeOne PG ↔ Supabase）

日常架构：
- 主库：**腾讯云 EdgeOne Makers PostgreSQL**（`TAROKIKI_PG_URL` / `TAROKIKI_PG_SECRET_KEY`）
- 备库：**Supabase**（`SUPABASE_URL` / `SUPABASE_SECRET_KEY`）
- 自动备份：`cron-job.org` 每天 `04:30`（Asia/Shanghai）调用 `POST https://tarokiki.cn/api/backup`
- 自动防呆锁：`/api/backup` 在当前主库不是 `edgeone` 时会直接返回 `409 backup-paused-failover`，阻止旧数据反向覆盖备用库。

---

## 一、故障发生：切换到 Supabase 顶上

1. **暂停 `cron-job.org` 备份任务**
   - 关闭 **Enable job**（虽然服务端已有 `409` 防呆锁，手动暂停可避免每天收到 `409` 告警邮件）。
2. **切换主库环境变量**
   - 在 EdgeOne Makers 项目环境变量中，临时移除或重命名 `TAROKIKI_PG_URL`、`TAROKIKI_PG_SECRET_KEY`（如加上 `_DISABLED` 后缀）。
   - 保留 `SUPABASE_URL`、`SUPABASE_SECRET_KEY`，保存并重新部署。
3. **验证切换成功**
   - 打开 `/admin`，确认顶栏徽章显示 **`Supabase`**，5 张核心表（含 `pinball_leaderboard`）读写正常。
4. **记录大致切换时间点**，方便后续复核。

---

## 二、EdgeOne 恢复后：无损回迁（Supabase → EdgeOne）

> 回迁完成并核对无误前，**保持主站继续跑在 Supabase、保持 `cron-job.org` 暂停**。

### 1. 检查 EdgeOne 数据库状态
- 确认 EdgeOne 实例可正常查询。
- 若是全新/重建实例，因 EdgeOne SQL 控制台单次执行限制 10,000 字符，请按顺序执行 3 个幂等脚本（索引见 [scripts/postgres-schema-init.sql](../scripts/postgres-schema-init.sql)）：
  1. [scripts/postgres-schema-init-01.sql](../scripts/postgres-schema-init-01.sql)（基础 5 张表、索引、RLS、权限与状态/心跳/峰值 RPC）
  2. [scripts/postgres-schema-init-02.sql](../scripts/postgres-schema-init-02.sql)（合成芋圆子与扫雷排行榜提交及管理后台原子改名 RPC）
  3. [scripts/pinball-migration.sql](../scripts/pinball-migration.sql)（菲比弹球排行榜表、提交/改名 RPC 及升级版 `admin_get_status`）

### 2. 执行无损合并回迁

在项目根目录打开 PowerShell，按顺序直接复制粘贴执行：

**① 注入当前窗口的环境变量**（仅当前终端有效，填好引号里的内容后整段粘贴）：
```powershell
$env:TAROKIKI_PG_URL = "https://..."
$env:TAROKIKI_PG_SECRET_KEY = "sk_..."
$env:SUPABASE_URL = "https://..."
$env:SUPABASE_SECRET_KEY = "sb_secret_..."
```

**② 先演练，查看拟新增与拟更新行数（不写入）**：
```powershell
node scripts/backup-edgeone-to-supabase.mjs --direction=supabase-to-edgeone --mode=merge --dry-run
```

**③ 确认无误后正式合并回 EdgeOne（不删除任何记录）**：
```powershell
node scripts/backup-edgeone-to-supabase.mjs --direction=supabase-to-edgeone --mode=merge
```

**④ 执行完毕后清理当前窗口环境变量**：
```powershell
Remove-Item Env:TAROKIKI_PG_URL, Env:TAROKIKI_PG_SECRET_KEY, Env:SUPABASE_URL, Env:SUPABASE_SECRET_KEY -ErrorAction SilentlyContinue
```

### 合并规则说明（`--mode=merge`，覆盖 5 张核心同步表，不含 `ny_presence`）
- `public.merge_leaderboard`：保留更高 `score`（同分保留更早 `updated_at`）；`is_hidden` 保守取 `OR`（任一侧隐藏则维持隐藏）。
- `public.sweeper_leaderboard`：保留更短 `elapsed_seconds`（同耗时保留更早 `updated_at`）；`is_hidden` 保守取 `OR`。
- `public.pinball_leaderboard`：保留更高 `score`（同分保留更早 `updated_at`）；`is_hidden` 保守取 `OR`。
- `public.merge_banned_words`：按 `word` 取并集，不覆盖已有词条、不删除。
- `public.site_config`：按 `updated_at` 保留较新配置。

### 3. 人工复核（约 1 分钟）
因为管理后台的改名、改分、隐藏操作当前不刷新 `updated_at`，若故障期间在 Supabase 上做过以下操作，请在 EdgeOne 上人工对齐：
- 删除过玩家或违禁词
- 人工调低过异常分数
- 取消隐藏过某条记录
- 给玩家改过名（避免旧名与新名并存）

---

## 三、切回 EdgeOne 主库并恢复日常备份

1. 在 EdgeOne Makers 环境变量中恢复 `TAROKIKI_PG_URL`、`TAROKIKI_PG_SECRET_KEY`（保留 `SUPABASE_*`），保存并重新部署。
2. 打开 `/admin`，确认顶栏徽章切回 **`EdgeOne`**，核对 5 张核心表行数与最新记录。
3. 在 `cron-job.org` 中先用 `https://tarokiki.cn/api/backup?dryRun=true` 点一次 **Test run**，确认返回 `200 OK` 且 `拟清理` 符合预期（通常为 `0`）。
4. 将 URL 改回 `https://tarokiki.cn/api/backup`，重新开启 **Enable job**。
