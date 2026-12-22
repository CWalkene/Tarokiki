import { appendFile } from 'node:fs/promises';
import { runEdgeOneToSupabaseBackup } from '../shared/dbBackup.js';

function isTruthyEnv(value) {
  return /^(1|true|yes)$/i.test(String(value ?? '').trim());
}

function parseOptions(argv) {
  const args = new Set(argv);
  return {
    dryRun: args.has('--dry-run') || isTruthyEnv(process.env.BACKUP_DRY_RUN),
    noPrune: args.has('--no-prune') || isTruthyEnv(process.env.BACKUP_NO_PRUNE),
    allowEmptyPrune:
      args.has('--allow-empty-prune') || isTruthyEnv(process.env.BACKUP_ALLOW_EMPTY_PRUNE),
  };
}

async function writeStepSummary(summary) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const lines = [
    '### EdgeOne → Supabase 数据库备份结果',
    '',
    ...(summary.dryRun
      ? ['> 当前为 **dry-run** 演练模式，未实际写入或删除目标库数据。', '']
      : []),
    '| 数据表 | EdgeOne 行数 | 写入/更新 | 清理过期 | 状态 |',
    '| --- | ---: | ---: | ---: | --- |',
    ...summary.tables.map(
      (t) =>
        `| \`public.${t.name}\` | ${t.sourceCount} | ${t.upserted} | ${t.pruned} | ${t.note} |`,
    ),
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
  console.error(`[backup] 备份失败：${err?.message || err}`);
  process.exitCode = 1;
});
