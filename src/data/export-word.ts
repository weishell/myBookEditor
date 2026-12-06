// 文章导出 Word(.docx)
//
// 设计取舍：
// 1. 纯前端生成，`docx` 库动态 import —— 不点导出就不加载，静态部署也能用；
// 2. 只承诺「结构 + 文本格式 + 图片 + 表格 + 列表」，画板/图表/公式等富插件导出为占位文字；
// 3. 图片走 fetch + ImageRun 内嵌，跨域取不到时降级成文字链接，不阻断整篇导出。
import type { Descendant } from 'slate';
import { BlockElementType } from '@/enums';

type DocxModule = typeof import('docx');

/** 单张图片在 Word 里的最大显示宽度（A4 去边距后约 600px） */
const MAX_IMAGE_WIDTH = 600;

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

/** 引用/提示块的配色（左边框 + 浅底色） */
const CALLOUT_COLORS: Record<string, { border: string; fill: string }> = {
  info: { border: '3370FF', fill: 'F0F5FF' },
  note: { border: '8F959E', fill: 'F5F6F7' },
  warning: { border: 'FA8C16', fill: 'FFF7E6' },
  tip: { border: '52C41A', fill: 'F6FFED' },
};

/** 导出并触发浏览器下载 */
export async function exportArticleToWord(
  article: { title: string },
  content: Descendant[],
): Promise<void> {
  const blob = await buildArticleDocx(article.title, content);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFileName(article.title || '未命名文档')}.docx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** 生成 docx Blob（拆出来便于测试） */
export async function buildArticleDocx(title: string, content: Descendant[]): Promise<Blob> {
  const docx = await import('docx');
  return new WordExporter(docx, title).build(content as any[]);
}

type CachedImage = { data: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp' } | null;

class WordExporter {
  private readonly docx: DocxModule;
  private readonly title: string;
  private readonly numberingConfig: any[] = [];
  private readonly listRefs = new Map<string, string>();
  /** 图片地址 → 二进制（null 表示取不到，导出时降级为文字） */
  private readonly imageCache = new Map<string, CachedImage>();

  constructor(docx: DocxModule, title: string) {
    this.docx = docx;
    this.title = title;
  }

  async build(content: any[]): Promise<Blob> {
    this.collectNumbering(content);
    // 图片必须先异步取好，后面的块映射才能保持同步
    await this.preloadImages(content);
    const children = this.blocks(content);

    const doc = new this.docx.Document({
      creator: '青柠脉动',
      title: this.title,
      description: '由青柠脉动文档编辑器导出',
      styles: {
        default: {
          document: {
            run: { font: 'Microsoft YaHei', size: 22 },
            paragraph: { spacing: { after: 120, line: 300 } },
          },
        },
        // Title 不是 docx 内置样式，自己定义一个大标题样式，避免 Word 回退成正文
        paragraphStyles: [
          {
            id: 'DocTitle',
            name: 'Doc Title',
            basedOn: 'Normal',
            next: 'Normal',
            quickFormat: true,
            run: { size: 36, bold: true, color: '1F2328' },
            paragraph: { spacing: { after: 120 } },
          },
        ],
      },
      numbering: { config: this.numberingConfig },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 }, // A4
              margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
            },
          },
          children,
        },
      ],
    });

    return this.docx.Packer.toBlob(doc);
  }

  /* ------------------------------ 块级映射 ------------------------------ */

  private blocks(nodes: any[]): any[] {
    const out: any[] = [];
    for (const node of nodes) out.push(...this.block(node));
    return out.length ? out : [this.paragraph([])];
  }

  private block(node: any): any[] {
    if (!node) return [];
    const type = node.type as string;
    const attrs = node.attrs || {};

    switch (type) {
      case BlockElementType.HEADING_TITLE:
        return this.headingTitle(node, attrs);

      case BlockElementType.PARAGRAPH:
        return [this.paragraph(this.inline(node.children), this.textBlockOptions(node))];

      case BlockElementType.HEADING: {
        const level = Math.min(6, Math.max(1, Number(attrs.level) || 1));
        const heading = [
          this.docx.HeadingLevel.HEADING_1,
          this.docx.HeadingLevel.HEADING_2,
          this.docx.HeadingLevel.HEADING_3,
          this.docx.HeadingLevel.HEADING_4,
          this.docx.HeadingLevel.HEADING_5,
          this.docx.HeadingLevel.HEADING_6,
        ][level - 1];
        return [
          this.paragraph(this.inline(node.children), { ...this.textBlockOptions(node), heading }),
        ];
      }

      case BlockElementType.BLOCKQUOTE:
      case BlockElementType.HINT_BLOCK:
        return [this.callout(node, attrs)];

      case BlockElementType.CODE_BLOCK:
        return this.codeBlock(node);

      case BlockElementType.TODO_LIST:
        return [this.todoItem(node, attrs)];

      case BlockElementType.IMAGE_BLOCK:
        return [this.imageBlock(attrs)];

      case BlockElementType.DIVIDER:
        return [
          this.paragraph([], {
            border: {
              bottom: { style: this.docx.BorderStyle.SINGLE, size: 6, color: 'D9D9D9', space: 1 },
            },
            spacing: { before: 120, after: 120 },
          }),
        ];

      case BlockElementType.TABLE:
        return [this.table(node, attrs)];

      case BlockElementType.COLUMN_GROUP:
      case BlockElementType.COLUMN:
        // 分栏导出时按顺序摊平，保留内容不保留版式
        return this.blocks(node.children || []);

      case BlockElementType.NUMBERED_LIST:
      case BlockElementType.BULLETED_LIST:
      case BlockElementType.LIST_ITEM:
        return this.legacyList(node, type, attrs);

      default:
        return this.fallback(node, type, attrs);
    }
  }

  private headingTitle(node: any, attrs: any): any[] {
    const out = [
      this.paragraph(this.inline(node.children), {
        style: 'DocTitle',
        alignment: this.docx.AlignmentType.CENTER,
        spacing: { after: 120 },
      }),
    ];
    const meta = [attrs.author, attrs.date].filter(Boolean).join(' · ');
    if (meta) {
      out.push(
        this.paragraph([new this.docx.TextRun({ text: meta, color: '8F959E', size: 20 })], {
          alignment: this.docx.AlignmentType.CENTER,
          spacing: { after: 240 },
        }),
      );
    }
    return out;
  }

  /** 段落/标题共用的对齐、缩进（lilist 在下方单独处理） */
  private textBlockOptions(node: any): Record<string, any> {
    const attrs = node.attrs || {};
    const opts: Record<string, any> = {};
    const alignment = this.alignment(attrs.align);
    if (alignment) opts.alignment = alignment;

    const indent = Number(attrs.indent) || 0;
    if (indent > 0) opts.indent = { left: indent * 360 };

    const lilist = attrs.lilist;
    if (lilist?.list_type === 'ol') {
      opts.numbering = { reference: this.listRefById(lilist.list_id), level: Math.min(8, indent) };
    } else if (lilist?.list_type === 'ul') {
      opts.bullet = { level: Math.min(8, indent) };
    }
    return opts;
  }

  private callout(node: any, attrs: any): any {
    const kind = String(attrs.type || 'note');
    const color = CALLOUT_COLORS[kind] || CALLOUT_COLORS.note;
    const cell = new this.docx.TableCell({
      shading: { type: this.docx.ShadingType.CLEAR, fill: color.fill, color: 'auto' },
      borders: {
        top: { style: this.docx.BorderStyle.SINGLE, size: 2, color: color.fill },
        bottom: { style: this.docx.BorderStyle.SINGLE, size: 2, color: color.fill },
        right: { style: this.docx.BorderStyle.SINGLE, size: 2, color: color.fill },
        left: { style: this.docx.BorderStyle.SINGLE, size: 18, color: color.border },
      },
      margins: { top: 120, bottom: 120, left: 180, right: 180 },
      children: this.blocks(node.children || []),
    });
    return new this.docx.Table({
      rows: [new this.docx.TableRow({ children: [cell] })],
      width: { size: 100, type: this.docx.WidthType.PERCENTAGE },
    });
  }

  private codeBlock(node: any): any[] {
    const lines = (node.children || []).filter(
      (child: any) => child?.type === BlockElementType.CODE_LINE,
    );
    const source = lines.length ? lines : [{ children: node.children || [] }];

    return source.map((line: any, index: number) => {
      const text = lineText(line);
      const first = index === 0;
      const last = index === source.length - 1;
      return this.paragraph(
        [new this.docx.TextRun({ text: text || ' ', font: 'Consolas', size: 19 })],
        {
          shading: { type: this.docx.ShadingType.CLEAR, fill: 'F6F8FA', color: 'auto' },
          spacing: { before: 0, after: 0, line: 240 },
          border: {
            left: { style: this.docx.BorderStyle.SINGLE, size: 12, color: 'E5E6EB', space: 6 },
            ...(first
              ? { top: { style: this.docx.BorderStyle.SINGLE, size: 4, color: 'E5E6EB', space: 4 } }
              : {}),
            ...(last
              ? {
                  bottom: {
                    style: this.docx.BorderStyle.SINGLE,
                    size: 4,
                    color: 'E5E6EB',
                    space: 4,
                  },
                }
              : {}),
          },
        },
      );
    });
  }

  private todoItem(node: any, attrs: any): any {
    const indent = Number(attrs.indent) || 0;
    const prefix = attrs.checked ? '☑ ' : '☐ ';
    return this.paragraph(
      [new this.docx.TextRun({ text: prefix, size: 22 }), ...this.inline(node.children)],
      {
        indent: { left: 360 * (indent + 1) },
        spacing: { after: 60 },
      },
    );
  }

  private legacyList(node: any, type: string, attrs: any): any[] {
    const indent = Number(attrs.indent) || 0;
    const listId = `legacy-${type}-${indent}`;
    const opts: Record<string, any> = {
      ...(type === BlockElementType.BULLETED_LIST
        ? { bullet: { level: Math.min(8, indent) } }
        : { numbering: { reference: this.listRefById(listId), level: Math.min(8, indent) } }),
    };
    const children = node.children || [];
    const firstIsBlock = children[0]?.type;
    return firstIsBlock ? this.blocks(children) : [this.paragraph(this.inline(children), opts)];
  }

  private fallback(node: any, type: string, attrs: any): any[] {
    if (type === BlockElementType.MENTION) {
      return [
        this.paragraph([new this.docx.TextRun({ text: `@${blockText(node)}`, color: '3370FF' })]),
      ];
    }
    const label = PLACEHOLDER_LABELS[type];
    if (label) {
      const extra = type === BlockElementType.FORMULA && attrs.value ? `：${attrs.value}` : '';
      return [
        this.paragraph(
          [
            new this.docx.TextRun({
              text: `[${label}] 此内容请在站内查看${extra}`,
              color: '8F959E',
              italics: true,
            }),
          ],
          { spacing: { after: 120 } },
        ),
      ];
    }
    // 未知块：优先按块级子节点递归，否则按行内文本处理
    if (Array.isArray(node.children) && node.children.length) {
      return node.children[0]?.type
        ? this.blocks(node.children)
        : [this.paragraph(this.inline(node.children))];
    }
    return [];
  }

  /* ------------------------------ 图片 ------------------------------ */

  /** 预取正文与表格里的所有图片，单张失败不影响其它 */
  private async preloadImages(nodes: any[]) {
    const urls = new Set<string>();
    const visit = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === BlockElementType.IMAGE_BLOCK && node.attrs?.url) {
        urls.add(String(node.attrs.url));
        return;
      }
      if (Array.isArray(node.children)) node.children.forEach(visit);
    };
    nodes.forEach(visit);

    const queue = Array.from(urls);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (cursor < queue.length) {
        const url = queue[cursor];
        cursor += 1;
        this.imageCache.set(url, await this.loadImage(url));
      }
    });
    await Promise.all(workers);
  }

  private async loadImage(url: string): Promise<CachedImage> {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) return null;
      let blob = await res.blob();
      const mime = blob.type.toLowerCase();

      let type: 'png' | 'jpg' | 'gif' | 'bmp' | null = null;
      if (mime === 'image/png') type = 'png';
      else if (mime === 'image/jpeg' || mime === 'image/jpg') type = 'jpg';
      else if (mime === 'image/gif') type = 'gif';
      else if (mime === 'image/bmp') type = 'bmp';

      // WebP / SVG / AVIF：Word 支持不稳定，统一转成 PNG
      if (!type) {
        blob = await blobToPng(blob);
        type = 'png';
      }

      return { data: new Uint8Array(await blob.arrayBuffer()), type };
    } catch (err) {
      console.warn('[export-word] 图片读取失败：', url, err);
      return null;
    }
  }

  private imageBlock(attrs: any): any {
    const url = String(attrs.url || '');
    const image = this.imageCache.get(url);
    if (!image) {
      return this.paragraph(
        [
          new this.docx.TextRun({
            text: `[图片] ${attrs.name || url || '图片无法读取'}`,
            color: '8F959E',
            italics: true,
          }),
        ],
        { spacing: { after: 120 } },
      );
    }

    const width = Math.max(40, Math.min(Number(attrs.width) || 480, MAX_IMAGE_WIDTH));
    const ratio =
      Number(attrs.width) && Number(attrs.height)
        ? Number(attrs.height) / Number(attrs.width)
        : 0.7;
    const height = Math.max(30, Math.round(width * ratio));

    return this.paragraph(
      [
        new this.docx.ImageRun({
          type: image.type,
          data: image.data,
          transformation: { width, height },
          altText: {
            title: attrs.name || '图片',
            description: attrs.name || '',
            name: attrs.name || '图片',
          },
        }),
      ],
      { alignment: this.docx.AlignmentType.CENTER, spacing: { before: 80, after: 120 } },
    );
  }

  /* ------------------------------ 表格 ------------------------------ */

  private table(node: any, attrs: any): any {
    const colWidths: number[] = Array.isArray(attrs.colWidths) ? attrs.colWidths : [];
    const headerRows: number[] = Array.isArray(attrs.headerRows) ? attrs.headerRows : [];
    const borderColor = toHexColor(attrs.borderColor) || 'BFBFBF';
    const borderSize = Math.max(2, Math.round((parsePx(attrs.borderWidth) || 1) * 4));

    const border = { style: this.docx.BorderStyle.SINGLE, size: borderSize, color: borderColor };
    const rows = (node.children || [])
      .filter((row: any) => row?.type === BlockElementType.TABLE_ROW)
      .map((row: any, rowIndex: number) => {
        const rowFill = toHexColor(row.attrs?.bgColor);
        let logicalCol = 0;
        const cells = (row.children || [])
          .filter((cell: any) => cell?.type === BlockElementType.TABLE_CELL)
          .map((cell: any) => {
            const cellAttrs = cell.attrs || {};
            const colspan = Math.max(1, Number(cellAttrs.colspan) || 1);
            const rowspan = Math.max(1, Number(cellAttrs.rowspan) || 1);
            const width = sumWidths(colWidths, logicalCol, colspan);
            logicalCol += colspan;

            const children = this.blocks(cell.children || []);
            return new this.docx.TableCell({
              children,
              columnSpan: colspan > 1 ? colspan : undefined,
              rowSpan: rowspan > 1 ? rowspan : undefined,
              width: width ? { size: width, type: this.docx.WidthType.DXA } : undefined,
              shading:
                rowFill || toHexColor(cellAttrs.bgColor) || headerRows.includes(rowIndex)
                  ? {
                      type: this.docx.ShadingType.CLEAR,
                      fill: rowFill || toHexColor(cellAttrs.bgColor) || 'F5F6F7',
                      color: 'auto',
                    }
                  : undefined,
              verticalAlign: this.cellAlign(cellAttrs.vertAlign),
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
            });
          });
        return new this.docx.TableRow({
          children: cells,
          tableHeader: headerRows.includes(rowIndex),
        });
      });

    return new this.docx.Table({
      rows,
      width: { size: 100, type: this.docx.WidthType.PERCENTAGE },
      borders: {
        top: border,
        bottom: border,
        left: border,
        right: border,
        insideHorizontal: border,
        insideVertical: border,
      },
    });
  }

  private cellAlign(value?: string): any {
    if (value === 'middle') return this.docx.VerticalAlign.CENTER;
    if (value === 'bottom') return this.docx.VerticalAlign.BOTTOM;
    return undefined;
  }

  /* ------------------------------ 行内 ------------------------------ */

  private inline(children: any[]): any[] {
    const out: any[] = [];
    for (const leaf of children || []) {
      if (!leaf || leaf.type) continue;
      const text = String(leaf.text ?? '').replace(/\n/g, ' ');
      if (!text) continue;

      const runOptions: Record<string, any> = { text };
      if (leaf.bold) runOptions.bold = true;
      if (leaf.italic) runOptions.italics = true;
      if (leaf.underline) runOptions.underline = { type: this.docx.UnderlineType.SINGLE };
      if (leaf.strikethrough) runOptions.strike = true;

      const color = toHexColor(leaf.color);
      if (color) runOptions.color = color;
      const highlight = toHexColor(leaf.highlight);
      if (highlight) {
        runOptions.shading = { type: this.docx.ShadingType.CLEAR, fill: highlight, color: 'auto' };
      }
      const font = firstFont(leaf.fontFamily);
      if (font) runOptions.font = font;
      if (leaf.code) {
        runOptions.font = 'Consolas';
        runOptions.size = 19;
        runOptions.shading = { type: this.docx.ShadingType.CLEAR, fill: 'F2F3F5', color: 'auto' };
      }

      const run = new this.docx.TextRun(runOptions);
      if (leaf.hyperlink) {
        out.push(
          new this.docx.ExternalHyperlink({
            link: leaf.hyperlink,
            children: [
              new this.docx.TextRun({
                ...runOptions,
                color: '0563C1',
                underline: { type: this.docx.UnderlineType.SINGLE },
              }),
            ],
          }),
        );
      } else {
        out.push(run);
      }
    }
    return out;
  }

  /* ------------------------------ 工具 ------------------------------ */

  private paragraph(children: any[], options: Record<string, any> = {}): any {
    return new this.docx.Paragraph({
      children: children.length ? children : [new this.docx.TextRun({ text: '' })],
      ...options,
    });
  }

  private alignment(value?: string): any {
    if (value === 'center') return this.docx.AlignmentType.CENTER;
    if (value === 'right') return this.docx.AlignmentType.RIGHT;
    return undefined;
  }

  /** 第一遍扫描：给每个有序列表 list_id 建一个独立编号流，列表从 1 开始 */
  private collectNumbering(nodes: any[]) {
    const visit = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (node.attrs?.lilist?.list_type === 'ol') {
        this.listRefById(node.attrs.lilist.list_id || 'default');
      }
      if (node.type === BlockElementType.NUMBERED_LIST) {
        this.listRefById('legacy-numbered-list');
      }
      if (Array.isArray(node.children)) node.children.forEach(visit);
    };
    nodes.forEach(visit);
  }

  private listRefById(listId: string): string {
    const existing = this.listRefs.get(listId);
    if (existing) return existing;

    const reference = `article-list-${this.listRefs.size + 1}`;
    this.listRefs.set(listId, reference);
    this.numberingConfig.push({
      reference,
      levels: Array.from({ length: 6 }, (_, level) => ({
        level,
        format: this.docx.LevelFormat.DECIMAL,
        text: `%${level + 1}.`,
        alignment: this.docx.AlignmentType.START,
        style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
      })),
    });
    return reference;
  }
}

/* ------------------------------ 纯函数 ------------------------------ */

function blockText(node: any): string {
  if (typeof node?.text === 'string') return node.text;
  if (Array.isArray(node?.children)) return node.children.map(blockText).join('');
  return '';
}

function lineText(node: any): string {
  if (typeof node?.text === 'string') return node.text;
  if (Array.isArray(node?.children)) return node.children.map(lineText).join('');
  return '';
}

function parsePx(value?: string): number {
  const n = parseFloat(String(value || '').replace(/px$/, ''));
  return Number.isFinite(n) ? n : 0;
}

function sumWidths(widths: number[], start: number, count: number): number {
  let total = 0;
  for (let i = start; i < start + count; i += 1) total += Number(widths[i]) || 160;
  return Math.round(total * 15); // px → twips
}

const NAMED_COLORS: Record<string, string> = {
  yellow: 'FFF3BF',
  red: 'FFC9C9',
  green: 'C3F0C8',
  blue: 'CBDFFF',
  gray: 'E9ECEF',
  orange: 'FFE0B2',
  purple: 'E5D4FF',
  pink: 'FFD6E7',
  cyan: 'C5F6FA',
};

function toHexColor(value?: string): string | undefined {
  if (!value) return undefined;
  const raw = String(value).trim();
  if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.slice(1).toUpperCase();
  if (/^#[0-9a-f]{8}$/i.test(raw)) return raw.slice(1, 7).toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    return raw
      .slice(1)
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(raw);
  if (rgb) {
    const [r, g, b] = rgb[1].split(',').map((part) => parseInt(part.trim(), 10));
    if ([r, g, b].every(Number.isFinite)) {
      return [r, g, b]
        .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    }
  }
  return NAMED_COLORS[raw.toLowerCase()];
}

/** 非 PNG/JPEG 图片先画到 canvas 再转 PNG，Word 兼容性最好 */
function blobToPng(blob: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 800;
        canvas.height = img.naturalHeight || 600;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas 不可用');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((out) => {
          URL.revokeObjectURL(url);
          if (out) resolve(out);
          else reject(new Error('图片转换失败'));
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片解码失败'));
    };
    img.src = url;
  });
}

function firstFont(value?: string): string | undefined {
  if (!value) return undefined;
  const first = String(value).split(',')[0].replace(/["']/g, '').trim();
  return first || undefined;
}

function sanitizeFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (safe || '未命名文档').slice(0, 80);
}
