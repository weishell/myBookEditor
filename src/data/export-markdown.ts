// 文章导出 Markdown(.md)
//
// 与导入侧（data/import-document.ts）对齐：front matter 的 title/summary 会被读取，
// 正文首个 H1 在标题一致时会被当成文章标题摘掉，所以这里导出的形态是
//   ---
//   title: xxx
//   summary: xxx
//   ---
//   # xxx
//   ...
// 再次导入即可还原标题与正文，形成往返。
//
// 取舍与 Word 导出一致：只承诺结构 + 行内格式 + 图片 + 表格 + 列表；
// 画板/图表/公式等富插件导出为占位文字，合并单元格按空格子摊平（Markdown 无合并语法）。
import type { Descendant } from 'slate';
import { BlockElementType } from '@/enums';

const PLACEHOLDER_LABELS: Partial<Record<string, string>> = {
  [BlockElementType.DRAWBOARD]: '画板',
  [BlockElementType.DRAWIO]: '流程图',
  [BlockElementType.CHART]: '图表',
  [BlockElementType.FORMULA]: '公式',
  [BlockElementType.FILE_BLOCK]: '附件',
  [BlockElementType.VIDEO_BLOCK]: '视频',
  [BlockElementType.EMBED]: '嵌入内容',
  [BlockElementType.COUNTDOWN]: '倒计时',
  [BlockElementType.CALENDAR]: '日历',
  [BlockElementType.TIMELINE]: '时间轴',
};

/** 导出并触发浏览器下载 */
export async function exportArticleToMarkdown(
  article: { title: string; summary?: string },
  content: Descendant[],
): Promise<void> {
  const text = buildArticleMarkdown(article, content);
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFileName(article.title || '未命名文档')}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** 生成 Markdown 文本（拆出来便于测试） */
export function buildArticleMarkdown(
  article: { title: string; summary?: string },
  content: Descendant[],
): string {
  const nodes = content as any[];
  const exporter = new MarkdownExporter();
  const blocks = exporter.blocks(nodes);

  // 正文里没有大标题块时补一个，保证导入侧能取到标题
  if (!nodes.some((node) => node?.type === BlockElementType.HEADING_TITLE)) {
    blocks.unshift(`# ${escapeInline(article.title)}`);
  }

  const head = ['---', `title: ${frontMatterValue(article.title)}`];
  const summary = String(article.summary ?? '').trim();
  if (summary) head.push(`summary: ${frontMatterValue(summary)}`);
  head.push('---');

  return `${head.join('\n')}\n\n${joinBlocks(blocks)}\n`;
}

class MarkdownExporter {
  /** 有序列表按 list_id 各自计数，避免整篇共用一个计数器 */
  private readonly orderedCounters = new Map<string, number>();

  blocks(nodes: any[]): string[] {
    const out: string[] = [];
    for (const node of nodes || []) out.push(...this.block(node).filter(Boolean));
    return out;
  }

  block(node: any): string[] {
    if (!node) return [];
    const type = node.type as string;
    const attrs = node.attrs || {};

    switch (type) {
      case BlockElementType.HEADING_TITLE:
        return [`# ${this.inline(node.children)}`];

      case BlockElementType.PARAGRAPH:
        return this.paragraph(node, attrs);

      case BlockElementType.HEADING: {
        // Markdown 最多 6 级，更深的标题降级成 H6，不丢文本
        const level = Math.min(6, Math.max(1, Number(attrs.level) || 1));
        return [`${'#'.repeat(level)} ${this.inline(node.children)}`];
      }

      case BlockElementType.BLOCKQUOTE:
      case BlockElementType.HINT_BLOCK:
        return [blockquote(this.blocks(node.children || []).join('\n\n'))];

      case BlockElementType.CODE_BLOCK:
        return [this.codeBlock(node)];

      case BlockElementType.TODO_LIST: {
        const indent = Math.max(0, Number(attrs.indent) || 0);
        const prefix = attrs.checked ? '- [x] ' : '- [ ] ';
        return [`${'  '.repeat(indent)}${prefix}${protectLineStart(this.inline(node.children))}`];
      }

      case BlockElementType.IMAGE_BLOCK:
        return this.imageBlock(attrs);

      case BlockElementType.DIVIDER:
        return ['---'];

      case BlockElementType.TABLE:
        return [this.table(node)];

      case BlockElementType.COLUMN_GROUP:
      case BlockElementType.COLUMN:
        // 分栏按顺序摊平，保留内容不保留版式
        return this.blocks(node.children || []);

      case BlockElementType.NUMBERED_LIST:
      case BlockElementType.BULLETED_LIST:
      case BlockElementType.LIST_ITEM:
        return this.legacyList(node, type);

      default:
        return this.fallback(node, type);
    }
  }

  private paragraph(node: any, attrs: any): string[] {
    const text = protectLineStart(this.inline(node.children));
    if (!text.trim()) return [];

    const lilist = attrs.lilist;
    if (lilist?.list_type === 'ol') {
      const indent = Math.max(0, Number(attrs.indent) || 0);
      const key = String(lilist.list_id || 'default');
      const next = (this.orderedCounters.get(key) ?? 0) + 1;
      this.orderedCounters.set(key, next);
      return [`${'  '.repeat(indent)}${next}. ${text}`];
    }
    if (lilist?.list_type === 'ul') {
      const indent = Math.max(0, Number(attrs.indent) || 0);
      return [`${'  '.repeat(indent)}- ${text}`];
    }
    return [text];
  }

  private codeBlock(node: any): string {
    const lines = (node.children || []).filter(
      (child: any) => child?.type === BlockElementType.CODE_LINE,
    );
    const source = lines.length ? lines : [{ children: node.children || [] }];
    const code = source
      .map(lineText)
      .join('\n')
      .replace(/\u200B/g, '');
    const language = String(node.attrs?.language ?? '').replace(/[^\w+#.-]/g, '');
    // 代码里本身就有反引号时，围栏要比最长的一段更长
    const fence = '`'.repeat(Math.max(3, longestBacktickRun(code) + 1));
    return `${fence}${language}\n${code}\n${fence}`;
  }

  private imageBlock(attrs: any): string[] {
    const url = String(attrs.url || '').trim();
    if (!url) return [];
    const alt = escapeInline(String(attrs.name || '图片'));
    return [`![${alt}](${url.replace(/ /g, '%20')})`];
  }

  private legacyList(node: any, type: string): string[] {
    const indent = Math.max(0, Number(node.attrs?.indent) || 0);
    const children = node.children || [];
    const inlineOnly = children.every((child: any) => typeof child?.text === 'string');

    if (inlineOnly) {
      const prefix = type === BlockElementType.NUMBERED_LIST ? '1. ' : '- ';
      return [`${'  '.repeat(indent)}${prefix}${protectLineStart(this.inline(children))}`];
    }

    const out: string[] = [];
    for (const child of children) {
      if (type === BlockElementType.LIST_ITEM && child?.type === BlockElementType.PARAGRAPH) {
        out.push(`${'  '.repeat(indent)}- ${protectLineStart(this.inline(child.children))}`);
      } else {
        out.push(...this.block(child));
      }
    }
    return out;
  }

  private fallback(node: any, type: string): string[] {
    if (type === BlockElementType.MENTION) {
      return [`@${this.inline(node.children)}`];
    }
    const label = PLACEHOLDER_LABELS[type];
    if (label) {
      const extra =
        type === BlockElementType.FORMULA && node.attrs?.value ? `：${node.attrs.value}` : '';
      return [`> *[${label}] 此内容请在站内查看${extra}*`];
    }
    // 未知块：优先按块级子节点递归，否则按行内文本处理
    if (Array.isArray(node.children) && node.children.length) {
      return node.children[0]?.type ? this.blocks(node.children) : [this.inline(node.children)];
    }
    return [];
  }

  private table(node: any): string {
    const rows = (node.children || []).filter(
      (row: any) => row?.type === BlockElementType.TABLE_ROW,
    );
    if (!rows.length) return '';

    // Markdown 没有合并单元格：colspan 展开成空格子，rowspan 在下方各行留空占位
    const grid: string[][] = [];
    const occupied: boolean[][] = [];
    rows.forEach((row: any, rowIndex: number) => {
      grid[rowIndex] = grid[rowIndex] || [];
      occupied[rowIndex] = occupied[rowIndex] || [];
      let col = 0;
      for (const cell of row.children || []) {
        if (cell?.type !== BlockElementType.TABLE_CELL) continue;
        while (occupied[rowIndex][col]) col += 1;

        const colspan = Math.max(1, Number(cell.attrs?.colspan) || 1);
        const rowspan = Math.max(1, Number(cell.attrs?.rowspan) || 1);
        const text = this.cellText(cell);

        for (let c = 0; c < colspan; c += 1) {
          grid[rowIndex][col + c] = c === 0 ? text : '';
          for (let r = rowIndex; r < rowIndex + rowspan; r += 1) {
            occupied[r] = occupied[r] || [];
            occupied[r][col + c] = true;
          }
        }
        col += colspan;
      }
    });

    const columns = Math.max(1, ...grid.map((cells) => cells.length));
    const line = (cells: string[]) =>
      `| ${Array.from({ length: columns }, (_, i) => cells[i] || '').join(' | ')} |`;
    const body = grid.map(line);
    const separator = `| ${Array.from({ length: columns }, () => '---').join(' | ')} |`;
    // GFM 必须有表头行：统一把第一行当表头（导入侧同样把首行标记为表头）
    return [body[0], separator, ...body.slice(1)].join('\n');
  }

  private cellText(cell: any): string {
    return this.blocks(cell.children || [])
      .join('<br>')
      .replace(/\|/g, '\\|')
      .replace(/\n/g, '<br>');
  }

  /** 行内节点 → Markdown；只保留可往返的格式，颜色/字号/高亮丢弃 */
  private inline(children: any[]): string {
    const out: string[] = [];
    for (const leaf of children || []) {
      if (!leaf) continue;

      // void 行内节点：公式、提及
      if (leaf.type) {
        if (leaf.type === BlockElementType.FORMULA) {
          out.push(`$${String(leaf.attrs?.value ?? '')}$`);
        } else if (leaf.type === BlockElementType.MENTION) {
          out.push(`@${plainText(leaf)}`);
        } else {
          out.push(plainText(leaf));
        }
        continue;
      }

      const text = cleanText(leaf.text);
      if (!text) continue;

      // 行内代码不转义，否则反引号里的内容会被改写
      if (leaf.code) {
        out.push(`\`${text.replace(/`/g, '\\`')}\``);
        continue;
      }

      let md = escapeInline(text);
      if (leaf.bold) md = wrapMark(md, '**');
      if (leaf.italic) md = wrapMark(md, '*');
      if (leaf.strikethrough) md = wrapMark(md, '~~');
      if (leaf.underline) md = wrapMark(md, '<u>', '</u>');
      if (leaf.hyperlink) md = `[${md}](${String(leaf.hyperlink)})`;
      out.push(md);
    }
    return out.join('');
  }
}

/* ------------------------------ 纯函数 ------------------------------ */

/** 去掉编辑器内部用的零宽字符，否则会混进代码块和正文 */
function cleanText(value: unknown): string {
  return String(value ?? '').replace(/\u200B/g, '');
}

function plainText(node: any): string {
  if (typeof node?.text === 'string') return cleanText(node.text);
  if (Array.isArray(node?.children)) return node.children.map(plainText).join('');
  return '';
}

function lineText(node: any): string {
  return plainText(node);
}

/** 行内转义：避免正文里的 Markdown 元字符被当成格式 */
function escapeInline(text: string): string {
  return text.replace(/[\\`*_[\]<>]/g, (ch) => `\\${ch}`);
}

/**
 * 包一层行内标记，并把首尾空白挪到标记外面。
 * `* 斜体*` 这种写法在 CommonMark 里不成立（`*` 后面不能紧跟空格），必须变成 ` *斜体*`。
 */
function wrapMark(text: string, open: string, close = open): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!match) return `${open}${text}${close}`;
  const [, lead, core, trail] = match;
  if (!core) return text;
  return `${lead}${open}${core}${close}${trail}`;
}

/** 列表项之间用单换行，保持紧凑列表；其余块之间空一行 */
function joinBlocks(blocks: string[]): string {
  let out = '';
  for (const block of blocks) {
    if (!block) continue;
    if (!out) {
      out = block;
      continue;
    }
    const prevLine = out.slice(out.lastIndexOf('\n') + 1);
    const nextLine = block.split('\n')[0];
    out += isListItem(prevLine) && isListItem(nextLine) ? '\n' : '\n\n';
    out += block;
  }
  return out;
}

function isListItem(line: string): boolean {
  return /^\s*(?:[-+*]|\d+\.)\s/.test(line);
}

/**
 * 段落开头的字符可能被误认成块语法（`# 标题`、`- 列表`、`> 引用`），补一个反斜杠。
 * 只处理行首，中间出现的 `#` 不用管。
 */
function protectLineStart(md: string): string {
  if (/^#{1,6}\s/.test(md)) return `\\${md}`;
  if (/^(?:[-+>]|\d+\.)\s/.test(md)) return `\\${md}`;
  return md;
}

function blockquote(md: string): string {
  if (!md.trim()) return '>';
  return md
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');
}

function longestBacktickRun(text: string): number {
  let max = 0;
  for (const run of text.match(/`+/g) || []) max = Math.max(max, run.length);
  return max;
}

/** front matter 只支持 `key: value`：含冒号/井号时用引号包起来，导入侧会去掉引号 */
function frontMatterValue(value: string): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  if (/[:#]/.test(flat) || /^["']/.test(flat) || /["']$/.test(flat)) {
    return `"${flat.replace(/"/g, '')}"`;
  }
  return flat;
}

function sanitizeFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (safe || '未命名文档').slice(0, 80);
}
