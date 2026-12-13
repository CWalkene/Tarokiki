export interface TextPlatform {
  el: HTMLElement;
  left: number;
  right: number;
  top: number;
  // 平台相对所属元素左上角的偏移，便于滚动时单元素零扫描同步
  leftOffset: number;
  rightOffset: number;
  topOffset: number;
}

const PLATFORM_TAGS = new Set([
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'P',
  'DT',
  'DD',
  'BLOCKQUOTE',
  'LABEL',
  'TIME',
  'A',
  'BUTTON',
  'SPAN',
]);
const SKIPPED_SUBTREE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const PARENT_TEXT_BLOCK_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, dt, dd, blockquote, label, time';
const MIN_PLATFORM_WIDTH = 24;

function hasVisualBox(el: HTMLElement, style: CSSStyleDeclaration): boolean {
  const bg = style.backgroundColor;
  const hasBg = bg !== '' && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
  const hasBgImage = style.backgroundImage !== '' && style.backgroundImage !== 'none';
  const hasBorder =
    parseFloat(style.borderTopWidth) > 0 &&
    style.borderTopStyle !== 'none' &&
    style.borderTopColor !== 'transparent' &&
    style.borderTopColor !== 'rgba(0, 0, 0, 0)';
  const inHeaderNav = Boolean(el.closest('header nav, [data-primary-nav="true"]'));
  return hasBg || hasBgImage || hasBorder || inHeaderNav;
}

function hasDirectTextContent(el: HTMLElement): boolean {
  for (let i = 0; i < el.childNodes.length; i += 1) {
    const child = el.childNodes[i];
    if (child.nodeType === Node.TEXT_NODE && child.nodeValue && child.nodeValue.trim().length > 0) {
      return true;
    }
  }
  return false;
}

function isElementHidden(style: CSSStyleDeclaration): boolean {
  if (style.display === 'none' || style.visibility === 'hidden') return true;
  // 允许正在执行淡入动画（如 fade-up）的元素正常被采集，仅排除静止隐藏的 opacity: 0 元素
  if (parseFloat(style.opacity) < 0.05 && style.animationName === 'none') return true;
  return false;
}

function collectTextLineRects(el: HTMLElement): DOMRect[] {
  const rawRects: DOMRect[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();

  const pushRangeRects = () => {
    const list = range.getClientRects();
    for (let i = 0; i < list.length; i += 1) {
      const r = list[i];
      if (r.width >= 6 && r.height >= 8) {
        rawRects.push(r);
      }
    }
  };

  let isFirstTextNode = true;
  let node = walker.nextNode();
  while (node) {
    const val = node.nodeValue;
    if (val && val.trim().length > 0) {
      range.selectNodeContents(node);
      pushRangeRects();

      // Blink 引擎中带 ::first-letter(float) 的首文本节点在 selectNodeContents 时会漏掉首行剩余片段，
      // 跳过首字符再取一次即可完整补回第一行字形包围盒。
      if (isFirstTextNode) {
        const firstCharIdx = val.search(/\S/);
        if (firstCharIdx >= 0 && firstCharIdx + 1 < val.length) {
          range.setStart(node, firstCharIdx + 1);
          range.setEnd(node, val.length);
          pushRangeRects();
        }
        isFirstTextNode = false;
      }
    }
    node = walker.nextNode();
  }
  range.detach();

  if (rawRects.length === 0) return [];

  // 将同一视觉行内相邻的文本片段合并为完整行盒，记录最小高度避免被首字下沉(float)撑大行高
  rawRects.sort((a, b) => a.top - b.top || a.left - b.left);
  const merged: { left: number; right: number; top: number; height: number }[] = [];

  for (const r of rawRects) {
    const prev = merged[merged.length - 1];
    const rowTolerance = prev ? Math.max(6, Math.min(prev.height, r.height) * 0.35) : 6;
    if (prev && Math.abs(r.top - prev.top) <= rowTolerance) {
      prev.left = Math.min(prev.left, r.left);
      prev.right = Math.max(prev.right, r.right);
      prev.top = Math.min(prev.top, r.top);
      prev.height = Math.min(prev.height, r.height);
    } else {
      merged.push({ left: r.left, right: r.right, top: r.top, height: r.height });
    }
  }

  return merged.map((m) => new DOMRect(m.left, m.top, m.right - m.left, m.height));
}

/**
 * 采集当前视口内所有可供菲比落脚的文字控件、精确文字行及指定头像平台。
 */
export function collectTextPlatforms(vw: number, vh: number): TextPlatform[] {
  const scopeRoot = document.getElementById('root') ?? document.body;
  const platforms: TextPlatform[] = [];
  const compactInteractiveCache = new WeakMap<HTMLElement, boolean>();

  // 使用 TreeWalker 整棵子树裁剪掉桌宠、电台、隐藏区域与 SVG，避免对内部大量子孙逐个 closest
  const walker = document.createTreeWalker(scopeRoot, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (!(node instanceof HTMLElement)) {
        return NodeFilter.FILTER_REJECT;
      }
      if (
        SKIPPED_SUBTREE_TAGS.has(node.tagName) ||
        node.getAttribute('data-phoebe-pet') === 'true' ||
        node.getAttribute('data-radio-dock') === 'true' ||
        node.getAttribute('aria-hidden') === 'true'
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      if (PLATFORM_TAGS.has(node.tagName) || node.hasAttribute('data-pet-perch')) {
        return NodeFilter.FILTER_ACCEPT;
      }
      return NodeFilter.FILTER_SKIP;
    },
  });

  let currentNode = walker.nextNode();
  while (currentNode) {
    const el = currentNode as HTMLElement;
    currentNode = walker.nextNode();

    const rect = el.getBoundingClientRect();
    if (
      rect.width < MIN_PLATFORM_WIDTH ||
      rect.height < 12 ||
      rect.bottom < 0 ||
      rect.top > vh ||
      rect.right < 0 ||
      rect.left > vw
    ) {
      continue;
    }

    const perchKind = el.getAttribute('data-pet-perch');
    if (perchKind === 'avatar') {
      const style = window.getComputedStyle(el);
      if (!isElementHidden(style)) {
        // 圆形头像顶部左右内缩 24%，贴合顶部圆弧避免脚底踩在圆外空气上
        const insetX = rect.width * 0.24;
        const left = Math.max(0, rect.left + insetX);
        const right = Math.min(vw, rect.right - insetX);
        const top = rect.top + 3;
        if (right - left >= MIN_PLATFORM_WIDTH && top >= 12 && top <= vh - 18) {
          platforms.push({
            el,
            left,
            right,
            top,
            leftOffset: left - rect.left,
            rightOffset: right - rect.left,
            topOffset: top - rect.top,
          });
        }
      }
      continue;
    }

    const tag = el.tagName;

    // 独立的 span（如卡片内的胶囊标签、跳转文案）仅在未被外层文字块包裹且自身含直接文字时采集
    if (tag === 'SPAN') {
      if (el.parentElement?.closest(PARENT_TEXT_BLOCK_SELECTOR)) continue;
      if (!hasDirectTextContent(el)) continue;
    }

    const text = el.textContent?.trim();
    if (!text) continue;

    const style = window.getComputedStyle(el);
    if (isElementHidden(style)) continue;

    const isInteractive = tag === 'A' || tag === 'BUTTON';

    // 整张大卡片若本身是 <a> 或 <button>，交由其内部标题/段落/标签承担落脚点而非整卡外框
    if (isInteractive && rect.height > 78) {
      continue;
    }

    // 嵌套在已采集的紧凑按钮内的子元素不重复生成平台
    const parentInteractive = el.parentElement?.closest<HTMLElement>('a, button');
    if (parentInteractive) {
      let isCompactParent = compactInteractiveCache.get(parentInteractive);
      if (isCompactParent === undefined) {
        isCompactParent = parentInteractive.getBoundingClientRect().height <= 78;
        compactInteractiveCache.set(parentInteractive, isCompactParent);
      }
      if (isCompactParent) {
        continue;
      }
    }

    if ((isInteractive || tag === 'SPAN') && rect.height <= 68 && hasVisualBox(el, style)) {
      const insetX = Math.min(8, rect.width * 0.12);
      const left = Math.max(0, rect.left + insetX);
      const right = Math.min(vw, rect.right - insetX);
      const top = rect.top + 1;
      if (right - left >= MIN_PLATFORM_WIDTH && top >= 12 && top <= vh - 18) {
        platforms.push({
          el,
          left,
          right,
          top,
          leftOffset: left - rect.left,
          rightOffset: right - rect.left,
          topOffset: top - rect.top,
        });
      }
      continue;
    }

    // 纯文本标题、段落与键值项通过 Range 获取每一行实际字形边界，防止踩到居中块级元素的左右空气
    const lineRects = collectTextLineRects(el);

    for (const line of lineRects) {
      if (line.width < MIN_PLATFORM_WIDTH) continue;
      if (line.top < 12 || line.top > vh - 18) continue;

      const fontAscentInset = Math.min(22, line.height * 0.16);
      const top = line.top + fontAscentInset;
      const left = Math.max(0, line.left);
      const right = Math.min(vw, line.right);
      if (right - left < MIN_PLATFORM_WIDTH) continue;

      platforms.push({
        el,
        left,
        right,
        top,
        leftOffset: left - rect.left,
        rightOffset: right - rect.left,
        topOffset: top - rect.top,
      });
    }
  }

  platforms.sort((a, b) => a.top - b.top || a.left - b.left);

  // 合并高度与水平位置几乎重合的重复平台
  const deduped: TextPlatform[] = [];
  for (const plat of platforms) {
    const dup = deduped.find(
      (p) =>
        Math.abs(p.top - plat.top) < 8 &&
        Math.min(p.right, plat.right) - Math.max(p.left, plat.left) >
          Math.min(p.right - p.left, plat.right - plat.left) * 0.6,
    );
    if (!dup) {
      deduped.push(plat);
    }
  }

  return deduped;
}
