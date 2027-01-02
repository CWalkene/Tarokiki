#!/usr/bin/env node
/**
 * 分层依赖边界静态守卫脚本（零外部依赖，仅使用 Node 内置模块）。
 *
 * 依据 docs/superpowers/specs/2027-01-03-layered-decoupling-design.md 第 3.2 节与第 6 节：
 * 1. 未解析相对导入检查（含静态 import/export from、动态 import() 与静态资源路径存在性）
 * 2. 静态依赖 0 循环检查（Tarjan SCC）
 * 3. 分层允许依赖矩阵校验（禁止前后端泄漏、跨特性横向耦合与下层逆向依赖）
 * 4. 遗留目录检查（禁止 src/utils/ 留存源码文件）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SCAN_DIRS = ['src', 'shared', 'edge-functions', 'worker'];
const SCAN_FILES = ['vite.config.ts', 'scripts/backup-edgeone-to-supabase.mjs'];

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs'];
const SOURCE_EXTENSION_SET = new Set(SOURCE_EXTENSIONS);
const ASSET_EXTENSION_SET = new Set([
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.flac',
  '.webp',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.ico',
  '.avif',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.json',
  '.txt',
  '.md',
  '.html',
  '.wasm',
]);

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'await',
  'yield',
  'new',
  'else',
  'do',
  'instanceof',
]);

const VALID_SRC_TARGET_LAYERS = new Set([
  'src/app',
  'src/pages',
  'src/components/shell',
  'src/components/ui',
  'src/context',
  'src/services',
  'src/hooks',
  'src/audio',
  'src/data',
  'src/lib',
  'src/i18n',
  'src/styles',
  'src/types',
  'src/assets',
]);

/** 第 3.2 节允许依赖矩阵（不含动态特性通配，特性规则在 checkLayerAllowed 中单独判定） */
const ALLOWED_TARGETS = {
  'shared/domain': new Set(['shared/domain']),
  'shared/server': new Set(['shared/server', 'shared/domain']),
  'edge-functions': new Set(['edge-functions', 'shared/server', 'shared/domain']),
  worker: new Set(['worker', 'shared/server', 'shared/domain']),
  scripts: new Set(['scripts', 'shared/server', 'shared/domain']),
  'vite.config.ts': new Set(['shared/domain']),
  'src/types': new Set(['src/types']),
  'src/styles': new Set(['src/styles']),
  'src/i18n': new Set(['src/i18n', 'src/types']),
  'src/lib': new Set(['src/lib', 'src/types', 'shared/domain']),
  'src/data': new Set(['src/data', 'src/lib', 'src/i18n', 'src/types']),
  'src/audio': new Set(['src/audio', 'src/lib', 'src/types', 'src/assets']),
  'src/hooks': new Set(['src/hooks', 'src/lib', 'src/types', 'shared/domain']),
  'src/services': new Set([
    'src/services',
    'src/audio',
    'src/lib',
    'src/i18n',
    'src/types',
    'shared/domain',
  ]),
  'src/context': new Set([
    'src/context',
    'src/services',
    'src/audio',
    'src/hooks',
    'src/lib',
    'src/i18n',
    'src/types',
    'shared/domain',
  ]),
  'src/components/ui': new Set([
    'src/components/ui',
    'src/context',
    'src/services',
    'src/hooks',
    'src/audio',
    'src/lib',
    'src/i18n',
    'src/styles',
    'src/types',
    'shared/domain',
  ]),
  'src/components/shell': new Set([
    'src/components/shell',
    'src/components/ui',
    'src/context',
    'src/services',
    'src/hooks',
    'src/audio',
    'src/data',
    'src/lib',
    'src/i18n',
    'src/styles',
    'src/types',
    'shared/domain',
  ]),
  'src/features': new Set([
    'src/components/shell',
    'src/components/ui',
    'src/context',
    'src/services',
    'src/hooks',
    'src/audio',
    'src/data',
    'src/lib',
    'src/i18n',
    'src/styles',
    'src/types',
    'shared/domain',
  ]),
  'src/pages': new Set([
    'src/pages',
    'src/components/shell',
    'src/components/ui',
    'src/context',
    'src/services',
    'src/hooks',
    'src/audio',
    'src/data',
    'src/lib',
    'src/i18n',
    'src/styles',
    'src/types',
    'shared/domain',
  ]),
  'src/app': new Set([...VALID_SRC_TARGET_LAYERS, 'shared/domain']),
};

function toPosix(filePath) {
  return filePath.split(path.sep).join('/');
}

function isFile(absPath) {
  try {
    return fs.statSync(absPath).isFile();
  } catch {
    return false;
  }
}

function isDirectory(absPath) {
  try {
    return fs.statSync(absPath).isDirectory();
  } catch {
    return false;
  }
}

function isSourceFileName(name) {
  if (name.endsWith('.d.ts') || name.endsWith('.d.mts') || name.endsWith('.d.cts')) {
    return false;
  }
  return SOURCE_EXTENSION_SET.has(path.extname(name).toLowerCase());
}

function walkSourceFiles(relDir, out = []) {
  const absDir = path.join(ROOT_DIR, relDir);
  if (!isDirectory(absDir)) return out;

  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
      continue;
    }
    const relPath = toPosix(path.join(relDir, entry.name));
    if (entry.isDirectory()) {
      walkSourceFiles(relPath, out);
    } else if (entry.isFile() && isSourceFileName(entry.name)) {
      out.push(relPath);
    }
  }
  return out;
}

function collectScanFiles() {
  const files = new Set();
  for (const dir of SCAN_DIRS) {
    for (const relPath of walkSourceFiles(dir)) {
      files.add(relPath);
    }
  }
  for (const relFile of SCAN_FILES) {
    const absPath = path.join(ROOT_DIR, relFile);
    if (isFile(absPath) && isSourceFileName(path.basename(relFile))) {
      files.add(toPosix(relFile));
    }
  }
  return [...files].sort();
}

function canStartRegex(prevToken) {
  if (!prevToken) return true;
  if (prevToken.type === 'punct') {
    return !['', ')', ']', '++', '--'].includes(prevToken.value);
  }
  if (prevToken.type === 'ident') {
    return REGEX_PRECEDING_KEYWORDS.has(prevToken.value);
  }
  return false;
}

function isIdentStart(ch) {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  );
}

function isIdentPart(ch) {
  const code = ch.charCodeAt(0);
  return isIdentStart(ch) || (code >= 48 && code <= 57);
}

/**
 * 轻量词法扫描：剥离块注释与行注释，正确保护字符串字面量、模板字符串与正则字面量。
 * 单/双引号字符串在遇到未转义换行时中止，避免 TSX 文本中的单引号吞噬后续行。
 */
function tokenize(source) {
  const tokens = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  const templateBraceDepths = [];

  if (source.startsWith('#!')) {
    while (i < len && source[i] !== '\n') i += 1;
  }

  function scanTemplateChunk(isHead) {
    const startLine = line;
    let content = '';
    while (i < len) {
      const ch = source[i];
      if (ch === '\\') {
        if (i + 1 < len) {
          if (source[i + 1] === '\r' && source[i + 2] === '\n') {
            line += 1;
            i += 3;
          } else {
            if (source[i + 1] === '\n') line += 1;
            content += source[i + 1];
            i += 2;
          }
        } else {
          i += 1;
        }
        continue;
      }
      if (ch === '`') {
        i += 1;
        if (isHead) {
          tokens.push({ type: 'string', value: content, line: startLine });
        } else {
          tokens.push({ type: 'other', value: 'template-end', line: startLine });
        }
        return;
      }
      if (ch === '$' && source[i + 1] === '{') {
        i += 2;
        templateBraceDepths.push(0);
        tokens.push({ type: 'other', value: 'template-expr', line: startLine });
        return;
      }
      if (ch === '\n') line += 1;
      content += ch;
      i += 1;
    }
  }

  while (i < len) {
    const ch = source[i];

    // 空白符
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }

    // 行注释 //
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }

    // 块注释 /* ... */
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      if (i < len) i += 2;
      continue;
    }

    // 单引号 / 双引号字符串
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      i += 1;
      let content = '';
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          if (i + 1 < len) {
            if (source[i + 1] === '\r' && source[i + 2] === '\n') {
              line += 1;
              i += 3;
            } else {
              if (source[i + 1] === '\n') line += 1;
              content += source[i + 1];
              i += 2;
            }
          } else {
            i += 1;
          }
          continue;
        }
        if (c === quote) {
          i += 1;
          closed = true;
          break;
        }
        if (c === '\n' || c === '\r') {
          break;
        }
        content += c;
        i += 1;
      }
      if (closed) {
        tokens.push({ type: 'string', value: content, line: startLine });
      } else {
        tokens.push({ type: 'other', value: 'unterminated-quote', line: startLine });
      }
      continue;
    }

    // 模板字符串
    if (ch === '`') {
      i += 1;
      scanTemplateChunk(true);
      continue;
    }

    // 模板插值内的花括号配对
    if (ch === '{' && templateBraceDepths.length > 0) {
      templateBraceDepths[templateBraceDepths.length - 1] += 1;
      tokens.push({ type: 'punct', value: '{', line });
      i += 1;
      continue;
    }
    if (ch === '}' && templateBraceDepths.length > 0) {
      const top = templateBraceDepths[templateBraceDepths.length - 1];
      if (top === 0) {
        templateBraceDepths.pop();
        i += 1;
        scanTemplateChunk(false);
        continue;
      }
      templateBraceDepths[templateBraceDepths.length - 1] = top - 1;
      tokens.push({ type: 'punct', value: '}', line });
      i += 1;
      continue;
    }

    // 正则字面量（跳过紧跟在 `<` 后的 JSX 闭合标签 `</`）
    if (ch === '/' && source[i - 1] !== '<') {
      const prev = tokens.length > 0 ? tokens[tokens.length - 1] : null;
      if (canStartRegex(prev)) {
        let j = i + 1;
        let inClass = false;
        let closed = false;
        while (j < len) {
          const c = source[j];
          if (c === '\n' || c === '\r') break;
          if (c === '\\') {
            j += 2;
            continue;
          }
          if (c === '[') {
            inClass = true;
          } else if (c === ']') {
            inClass = false;
          } else if (c === '/' && !inClass) {
            closed = true;
            j += 1;
            break;
          }
          j += 1;
        }
        if (closed) {
          while (j < len && /[a-zA-Z]/.test(source[j])) j += 1;
          tokens.push({ type: 'other', value: 'regex', line });
          i = j;
          continue;
        }
      }
    }

    // 标识符 / 关键字
    if (isIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < len && isIdentPart(source[i])) i += 1;
      tokens.push({ type: 'ident', value: source.slice(start, i), line });
      continue;
    }

    // 数字字面量
    if (ch >= '0' && ch <= '9') {
      const start = i;
      i += 1;
      while (i < len && /[0-9a-fA-FxXoObBn._]/.test(source[i])) i += 1;
      tokens.push({ type: 'other', value: source.slice(start, i), line });
      continue;
    }

    // 双字符运算符（用于正则前缀判定）
    const two = source.slice(i, i + 2);
    if (two === '=>' || two === '++' || two === '--') {
      tokens.push({ type: 'punct', value: two, line });
      i += 2;
      continue;
    }

    tokens.push({ type: 'punct', value: ch, line });
    i += 1;
  }

  return tokens;
}

/**
 * 从 token 流中提取全部静态 import/export from 与动态 import('...')。
 */
function extractImports(source) {
  const tokens = tokenize(source);
  const imports = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;

    if (tok.type === 'ident' && tok.value === 'import') {
      if (prev?.type === 'punct' && prev.value === '.') continue;
      const next = tokens[i + 1];
      if (!next) break;

      // import.meta.*
      if (next.type === 'punct' && next.value === '.') continue;

      // 动态 import('...') 或 TS import('./foo').Bar
      if (next.type === 'punct' && next.value === '(') {
        const arg = tokens[i + 2];
        const afterArg = tokens[i + 3];
        if (
          arg?.type === 'string' &&
          afterArg?.type === 'punct' &&
          (afterArg.value === ')' || afterArg.value === ',')
        ) {
          imports.push({ specifier: arg.value, kind: 'dynamic', line: tok.line });
          i += 3;
        }
        continue;
      }

      // 副作用导入 import './index.css'
      if (next.type === 'string') {
        imports.push({ specifier: next.value, kind: 'static', line: tok.line });
        i += 1;
        continue;
      }

      // 静态导入 import ... from '...'
      let braceDepth = 0;
      for (let j = i + 1; j < tokens.length; j += 1) {
        const t = tokens[j];
        if (
          braceDepth === 0 &&
          t.type === 'ident' &&
          t.value === 'from' &&
          tokens[j + 1]?.type === 'string'
        ) {
          imports.push({ specifier: tokens[j + 1].value, kind: 'static', line: tok.line });
          i = j + 1;
          break;
        }
        if (t.type === 'punct' && t.value === '{') {
          braceDepth += 1;
        } else if (t.type === 'punct' && t.value === '}') {
          if (braceDepth === 0) break;
          braceDepth -= 1;
        } else if (
          t.type === 'ident' ||
          (t.type === 'punct' && (t.value === ',' || t.value === '*')) ||
          (braceDepth > 0 && t.type === 'string')
        ) {
          continue;
        } else {
          break;
        }
      }
      continue;
    }

    if (tok.type === 'ident' && tok.value === 'export') {
      if (prev?.type === 'punct' && prev.value === '.') continue;
      let j = i + 1;
      if (tokens[j]?.type === 'ident' && tokens[j].value === 'type') {
        j += 1;
      }
      if (tokens[j]?.type === 'punct' && tokens[j].value === '*') {
        j += 1;
        if (tokens[j]?.type === 'ident' && tokens[j].value === 'as') {
          j += 2;
        }
      } else if (tokens[j]?.type === 'punct' && tokens[j].value === '{') {
        let depth = 0;
        let matched = false;
        while (j < tokens.length) {
          if (tokens[j].type === 'punct' && tokens[j].value === '{') {
            depth += 1;
          } else if (tokens[j].type === 'punct' && tokens[j].value === '}') {
            depth -= 1;
            if (depth === 0) {
              j += 1;
              matched = true;
              break;
            }
          } else if (tokens[j].type === 'punct' && tokens[j].value === ';') {
            break;
          }
          j += 1;
        }
        if (!matched) continue;
      } else {
        continue;
      }

      if (
        tokens[j]?.type === 'ident' &&
        tokens[j].value === 'from' &&
        tokens[j + 1]?.type === 'string'
      ) {
        imports.push({ specifier: tokens[j + 1].value, kind: 'static', line: tok.line });
        i = j + 1;
      }
    }
  }

  return imports;
}

function resolveRelativeImport(fromRelPath, specifier) {
  const cleanSpec = specifier.replace(/[?#].*$/, '');
  const fromAbs = path.join(ROOT_DIR, fromRelPath);
  const baseAbs = path.resolve(path.dirname(fromAbs), cleanSpec);
  const ext = path.extname(cleanSpec).toLowerCase();

  // 非 JS/TS 静态资源：检验路径存在性，但跳过 JS/TS 模块依赖图
  if (ASSET_EXTENSION_SET.has(ext)) {
    if (isFile(baseAbs)) {
      return { resolved: toPosix(path.relative(ROOT_DIR, baseAbs)), isAsset: true };
    }
    return { resolved: null, isAsset: true };
  }

  // 1. 精确文件命中
  if (isFile(baseAbs)) {
    const rel = toPosix(path.relative(ROOT_DIR, baseAbs));
    if (isSourceFileName(path.basename(baseAbs))) {
      return { resolved: rel, isAsset: false };
    }
    return { resolved: rel, isAsset: true };
  }

  // 2. TS ESM 中书写 `.js`/`.mjs` 指向 `.ts`/`.tsx` 源码的兼容回退
  if (ext === '.js') {
    const stem = baseAbs.slice(0, -3);
    for (const candidateExt of ['.ts', '.tsx', '.jsx']) {
      if (isFile(stem + candidateExt)) {
        return { resolved: toPosix(path.relative(ROOT_DIR, stem + candidateExt)), isAsset: false };
      }
    }
  } else if (ext === '.mjs') {
    const stem = baseAbs.slice(0, -4);
    if (isFile(`${stem}.mts`)) {
      return { resolved: toPosix(path.relative(ROOT_DIR, `${stem}.mts`)), isAsset: false };
    }
  }

  // 3. 省略扩展名
  for (const candidateExt of SOURCE_EXTENSIONS) {
    if (isFile(baseAbs + candidateExt)) {
      return { resolved: toPosix(path.relative(ROOT_DIR, baseAbs + candidateExt)), isAsset: false };
    }
  }

  // 4. 目录 index 入口
  if (isDirectory(baseAbs)) {
    for (const candidateExt of SOURCE_EXTENSIONS) {
      const indexFile = path.join(baseAbs, `index${candidateExt}`);
      if (isFile(indexFile)) {
        return { resolved: toPosix(path.relative(ROOT_DIR, indexFile)), isAsset: false };
      }
    }
  }

  return { resolved: null, isAsset: false };
}

function classifyLayer(relPath) {
  if (relPath === 'vite.config.ts') {
    return { layer: 'vite.config.ts', label: 'vite.config.ts' };
  }
  if (relPath.startsWith('shared/domain/')) {
    return { layer: 'shared/domain', label: 'shared/domain' };
  }
  if (relPath.startsWith('shared/server/')) {
    return { layer: 'shared/server', label: 'shared/server' };
  }
  if (relPath.startsWith('shared/')) {
    return {
      layer: 'shared(legacy)',
      label: 'shared(legacy)',
      unclassified: true,
      hint: '应归入 shared/domain/ 或 shared/server/',
    };
  }
  if (relPath.startsWith('edge-functions/')) {
    return { layer: 'edge-functions', label: 'edge-functions' };
  }
  if (relPath.startsWith('worker/')) {
    return { layer: 'worker', label: 'worker' };
  }
  if (relPath.startsWith('scripts/')) {
    return { layer: 'scripts', label: 'scripts' };
  }
  if (relPath === 'src/main.tsx' || relPath === 'src/App.tsx' || relPath.startsWith('src/app/')) {
    return { layer: 'src/app', label: 'src/app' };
  }
  if (relPath.startsWith('src/pages/')) {
    return { layer: 'src/pages', label: 'src/pages' };
  }
  if (relPath.startsWith('src/features/')) {
    const rest = relPath.slice('src/features/'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) {
      return {
        layer: 'src/features(unclassified)',
        label: 'src/features(unclassified)',
        unclassified: true,
        hint: '特性文件必须位于 src/features/<name>/ 子目录下',
      };
    }
    const feature = rest.slice(0, slashIdx);
    return { layer: 'src/features', feature, label: `src/features/${feature}` };
  }
  if (relPath.startsWith('src/components/shell/')) {
    return { layer: 'src/components/shell', label: 'src/components/shell' };
  }
  if (relPath.startsWith('src/components/ui/')) {
    return { layer: 'src/components/ui', label: 'src/components/ui' };
  }
  if (relPath.startsWith('src/components/')) {
    return {
      layer: 'src/components(legacy)',
      label: 'src/components(legacy)',
      unclassified: true,
      hint: '应归入 src/components/shell/、src/components/ui/ 或 src/features/<name>/',
    };
  }
  if (relPath.startsWith('src/context/')) {
    return { layer: 'src/context', label: 'src/context' };
  }
  if (relPath.startsWith('src/services/')) {
    return { layer: 'src/services', label: 'src/services' };
  }
  if (relPath.startsWith('src/hooks/')) {
    return { layer: 'src/hooks', label: 'src/hooks' };
  }
  if (relPath.startsWith('src/audio/')) {
    return { layer: 'src/audio', label: 'src/audio' };
  }
  if (relPath.startsWith('src/data/')) {
    return { layer: 'src/data', label: 'src/data' };
  }
  if (relPath.startsWith('src/lib/')) {
    return { layer: 'src/lib', label: 'src/lib' };
  }
  if (relPath.startsWith('src/i18n/')) {
    return { layer: 'src/i18n', label: 'src/i18n' };
  }
  if (relPath.startsWith('src/styles/')) {
    return { layer: 'src/styles', label: 'src/styles' };
  }
  if (relPath.startsWith('src/types/')) {
    return { layer: 'src/types', label: 'src/types' };
  }
  if (relPath.startsWith('src/assets/')) {
    return { layer: 'src/assets', label: 'src/assets' };
  }
  if (relPath.startsWith('src/utils/')) {
    return {
      layer: 'src/utils(legacy)',
      label: 'src/utils(legacy)',
      unclassified: true,
      hint: '遗留目录 src/utils/ 应拆解至 src/lib、src/audio、src/services、src/app 或 src/features/*',
    };
  }
  return {
    layer: 'unknown',
    label: 'unknown',
    unclassified: true,
    hint: '文件位于分层矩阵之外的未归类路径',
  };
}

function checkLayerEdge(fromRelPath, toRelPath) {
  const from = classifyLayer(fromRelPath);
  const to = classifyLayer(toRelPath);

  const isFromFrontend = fromRelPath.startsWith('src/') || fromRelPath === 'vite.config.ts';
  if (isFromFrontend && to.layer === 'shared/server') {
    return `前端/构建配置（${from.label}）严禁引用服务端模块 shared/server`;
  }
  if (from.layer === 'shared/domain' && (to.layer === 'shared/server' || toRelPath.startsWith('src/'))) {
    return `shared/domain 严禁引用 ${to.label}`;
  }
  if (from.layer === 'src/features' && to.layer === 'src/features') {
    if (from.feature === to.feature) return null;
    return `禁止跨特性横向依赖：${from.label} -> ${to.label}`;
  }
  if (from.unclassified) {
    if (to.unclassified) {
      return `源（${from.label}）与目标（${to.label}）均属于遗留/未归类路径`;
    }
    return `源位于遗留/未归类目录 ${from.label}（${from.hint}）`;
  }
  if (to.unclassified) {
    return `目标位于遗留/未归类目录 ${to.label}（${to.hint}）`;
  }

  if (to.layer === 'src/features') {
    if (from.layer === 'src/pages' || from.layer === 'src/app') return null;
    return `层级 ${from.label} 不允许依赖特性层 ${to.label}`;
  }

  const allowed = ALLOWED_TARGETS[from.layer];
  if (!allowed || !allowed.has(to.layer)) {
    return `层级 ${from.label} 不允许依赖 ${to.label}`;
  }
  return null;
}

/**
 * 使用 Tarjan SCC 算法检测全仓静态依赖图中的全部循环依赖。
 */
function findStaticCycles(nodes, staticAdj) {
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const sccs = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of staticAdj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        component.push(w);
        if (w === v) break;
      }
      if (component.length > 1) {
        sccs.push(component.sort());
      } else if (component.length === 1 && staticAdj.get(v)?.has(v)) {
        sccs.push(component);
      }
    }
  }

  for (const node of nodes) {
    if (!indices.has(node)) {
      strongConnect(node);
    }
  }

  return sccs.map((component) => ({
    nodes: component,
    sampleCycle: extractSampleCycle(component, staticAdj),
  }));
}

function extractSampleCycle(component, staticAdj) {
  const memberSet = new Set(component);
  const start = component[0];
  if (staticAdj.get(start)?.has(start)) {
    return [start, start];
  }

  // BFS 寻找从 start 出发再回到 start 的最短代表环
  const queue = [[start]];
  const visited = new Set([start]);
  while (queue.length > 0) {
    const currentPath = queue.shift();
    const tail = currentPath[currentPath.length - 1];
    for (const next of [...(staticAdj.get(tail) ?? [])].sort()) {
      if (!memberSet.has(next)) continue;
      if (next === start) {
        return [...currentPath, start];
      }
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...currentPath, next]);
      }
    }
  }
  return [...component, start];
}

function main() {
  const files = collectScanFiles();
  const staticAdj = new Map(files.map((f) => [f, new Set()]));

  const unresolvedImports = [];
  const layerViolationMap = new Map();
  let totalJsEdges = 0;
  let staticJsEdges = 0;
  let dynamicJsEdges = 0;
  let verifiedAssetRefs = 0;

  for (const file of files) {
    const absPath = path.join(ROOT_DIR, file);
    const source = fs.readFileSync(absPath, 'utf8');
    const imports = extractImports(source);

    for (const imp of imports) {
      if (
        imp.specifier !== '.' &&
        imp.specifier !== '..' &&
        !imp.specifier.startsWith('./') &&
        !imp.specifier.startsWith('../')
      ) {
        continue;
      }

      const { resolved, isAsset } = resolveRelativeImport(file, imp.specifier);
      if (!resolved) {
        unresolvedImports.push({
          from: file,
          line: imp.line,
          specifier: imp.specifier,
          kind: imp.kind,
        });
        continue;
      }

      if (isAsset) {
        verifiedAssetRefs += 1;
        continue;
      }

      totalJsEdges += 1;
      if (imp.kind === 'static') {
        staticJsEdges += 1;
        staticAdj.get(file).add(resolved);
      } else {
        dynamicJsEdges += 1;
      }

      const reason = checkLayerEdge(file, resolved);
      if (reason) {
        const key = `${file} -> ${resolved} [${imp.kind}]`;
        const existing = layerViolationMap.get(key);
        if (existing) {
          existing.lines.push(imp.line);
        } else {
          layerViolationMap.set(key, {
            from: file,
            to: resolved,
            kind: imp.kind,
            lines: [imp.line],
            reason,
          });
        }
      }
    }
  }

  const cycles = findStaticCycles(files, staticAdj);
  const layerViolations = [...layerViolationMap.values()];
  const legacyUtilsFiles = walkSourceFiles('src/utils').sort();

  const totalIssues =
    unresolvedImports.length +
    cycles.length +
    layerViolations.length +
    (legacyUtilsFiles.length > 0 ? 1 : 0);

  if (totalIssues === 0) {
    console.log(
      `[check:deps] 通过：扫描 ${files.length} 个源码文件，校验 ${totalJsEdges} 条相对模块依赖（静态 ${staticJsEdges} / 动态 ${dynamicJsEdges}）与 ${verifiedAssetRefs} 条静态资源引用；0 未解析导入，0 循环依赖，0 层级违规，无遗留 src/utils/。`,
    );
    return;
  }

  console.error(
    `[check:deps] 失败：扫描 ${files.length} 个源码文件，${totalJsEdges} 条相对模块依赖（静态 ${staticJsEdges} / 动态 ${dynamicJsEdges}），发现以下问题：`,
  );

  if (unresolvedImports.length > 0) {
    console.error(`\n[1] 未解析的相对导入（${unresolvedImports.length} 处）：`);
    for (const item of unresolvedImports) {
      const kindTag = item.kind === 'dynamic' ? 'dynamic import' : 'static';
      console.error(`  - ${item.from}:${item.line} (${kindTag}) -> "${item.specifier}"`);
    }
  }

  if (cycles.length > 0) {
    console.error(`\n[2] 静态循环依赖（${cycles.length} 组 SCC）：`);
    cycles.forEach((cycle, idx) => {
      console.error(`  - 环 #${idx + 1}（${cycle.nodes.length} 个文件）：${cycle.sampleCycle.join(' -> ')}`);
    });
  }

  if (layerViolations.length > 0) {
    console.error(`\n[3] 层级边界违规（${layerViolations.length} 条边）：`);
    for (const item of layerViolations) {
      const lineStr = item.lines.map((n) => `L${n}`).join(',');
      const kindTag = item.kind === 'dynamic' ? ' [dynamic]' : '';
      console.error(`  - ${item.from} (${lineStr})${kindTag} -> ${item.to}`);
      console.error(`      原因：${item.reason}`);
    }
  }

  if (legacyUtilsFiles.length > 0) {
    console.error(
      `\n[4] 遗留目录违规：src/utils/ 仍存在且包含 ${legacyUtilsFiles.length} 个源码文件（需按设计文档迁出并删除 src/utils/）：`,
    );
    for (const f of legacyUtilsFiles) {
      console.error(`  - ${f}`);
    }
  }

  console.error(
    `\n[check:deps] 汇总：未解析导入 ${unresolvedImports.length}，静态循环 ${cycles.length}，层级违规 ${layerViolations.length}，遗留 src/utils/ 文件 ${legacyUtilsFiles.length}。`,
  );
  process.exitCode = 1;
}

main();
