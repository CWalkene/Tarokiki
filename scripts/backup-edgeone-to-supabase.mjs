import { appendFile } from 'node:fs/promises';
import { runEdgeOneToSupabaseBackup } from '../shared/server/dbBackup.js';

function isTruthyEnv(value) {
  return /^(1|true|yes)$/i.test(String(value ?? '').trim());
}

function readFlagValue(argv, name) {
  const prefix = `${name}=`;
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith(prefix)) {
      return token.slice(prefix.length).trim();
    }
    if (token === name && i + 1 < argv.length) {
      return String(argv[i + 1]).trim();
    }
  }
  return '';
}

function parseOptions(argv) {
  const args = new Set(argv);
  const direction =
    readFlagValue(argv, '--direction') ||
    String(process.env.BACKUP_DIRECTION ?? '').trim() ||
    'edgeone-to-supabase';
  const mode =
    readFlagValue(argv, '--mode') ||
    String(process.env.BACKUP_MODE ?? '').trim() ||
    'mirror';

  return {
    direction,
    mode,
    dryRun: args.has('--dry-run') || isTruthyEnv(process.env.BACKUP_DRY_RUN),
    noPrune: args.has('--no-prune') || isTruthyEnv(process.env.BACKUP_NO_PRUNE),
    allowEmptyPrune:
      args.has('--allow-empty-prune') || isTruthyEnv(process.env.BACKUP_ALLOW_EMPTY_PRUNE),
    allowMassPrune:
      args.has('--allow-mass-prune') || isTruthyEnv(process.env.BACKUP_ALLOW_MASS_PRUNE),
  };
}

async function writeStepSummary(summary) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const routeLabel =
    summary.direction === 'supabase-to-edgeone'
      ? 'Supabase → EdgeOne'
      : 'EdgeOne → Supabase';
  const lines = [
    `### ${routeLabel} 数据库同步结果（${summary.mode}）`,
    '',
    ...(summary.dryRun
      ? ['> 当前为 **dry-run** 演练模式，未实际写入或删除目标库数据。', '']
      : []),
    ...(summary.mode === 'merge'
      ? [
          '| 数据表 | 源表行数 | 目标表行数 | 新增 | 更新 | 状态 |',
          '| --- | ---: | ---: | ---: | ---: | --- |',
          ...summary.tables.map(
            (t) =>
              `| \`public.${t.name}\` | ${t.sourceCount} | ${t.targetCount} | ${t.inserted} | ${t.updated} | ${t.note} |`,
          ),
        ]
      : [
          '| 数据表 | 源表行数 | 写入/更新 | 清理过期 | 状态 |',
          '| --- | ---: | ---: | ---: | --- |',
          ...summary.tables.map(
            (t) =>
              `| \`public.${t.name}\` | ${t.sourceCount} | ${t.upserted} | ${t.pruned} | ${t.note} |`,
          ),
        ]),
    '',
    `总耗时：${summary.elapsedMs} ms`,
    '',
  ];
  await appendFile(summaryPath, lines.join('\n'), 'utf8');
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const summary = await runEdgeOneToSupabaseBackup(process.env, {
    ...options,
    timeoutMs: 30000,
    onLog: (msg, level) => {
      if (level === 'warn') console.warn(msg);
      else console.log(msg);
    },
  });
  await writeStepSummary(summary);
}

main().catch((err) => {
  console.error(`[backup] 任务失败：${err?.message || err}`);
  process.exitCode = 1;
});
