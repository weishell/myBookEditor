// 文档导入：把 Markdown / Word(.docx) 转成站点的 Slate 数据结构并新建文章
//
// 复用点：
// - Markdown → HTML：editor-extensions/markdown.ts（marked）
// - HTML → 块：editor-extensions/withPasteConversion.ts 的 htmlToBlocks
// - 图片落盘：data/media.ts（/api/upload、/api/upload/remote）
//
// ⚠️ 这里刻意不在文件顶部静态 import 上面两个转换模块：它们依赖 slate / DOMParser，
// 拉力很大。导入是低频动作，进到函数内部再动态 import，列表页首屏不受影响。
import { v4 as uuidv4 } from 'uuid';
import type { Descendant } from 'slate';
import { BlockElementType } from '@/enums';
import { createArticle } from './bootstrap';
import { getDataState, canWrite } from './store';
import { uploadBinary, uploadRemoteImage } from './media';
import { isDataImageUrl, isHttpUrl } from '@/utils/url';
import type { ArticleIndex } from './types';

export type ImportFileKind = 'markdown' | 'docx';

export interface ImportOutcome {
  article: ArticleIndex;
  /** 正文顶层块数量（不含补的标题块） */
  blocks: number;
  images: { total: number; failed: number };
  /** 给用户看的降级说明，例如「相对路径图片已忽略」 */
  notes: string[];
}

/** 图片显示宽度上限，与 plugins/image/uploadImage.ts 保持一致 */
const MAX_DISPLAY_WIDTH = 800;

/** data: 图片转文件时的扩展名映射 */
const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

/** 判断文件是否可导入；不支持返回 null */
export function detectImportKind(file: File): ImportFileKind | null {
  const name = (file.name || '').toLowerCase();
  if (/\.(md|markdown)$/.test(name)) return 'markdown';
  if (/\.docx$/.test(name)) return 'docx';
  return null;
}

/** 导入一篇文档（只处理第一个文件） */
export async function importDocumentFile(file: File): Promise<ImportOutcome> {
  if (!canWrite()) throw new Error('当前为只读模式，无法导入文档');

  const kind = detectImportKind(file);
  if (!kind) throw new Error('仅支持 .md、.markdown、.docx 文件');

  const { html, sourceTitle, sourceSummary, notes, messages } =
    kind === 'markdown' ? await parseMarkdown(file) : await convertDocx(file);

  const { htmlToBlocks } = await import('@/editor-extensions/withPasteConversion');
  let blocks = htmlToBlocks(html) as any[];

  // 标题优先级：文档元信息 → 首个 H1 → 文件名。
  // 使用了首个 H1 就把它从正文里摘掉，避免和文章大标题块重复。
  let title = sourceTitle.trim();
  const first = blocks[0];
  const firstH1 =
    first?.type === BlockElementType.HEADING && Number(first.attrs?.level ?? 1) === 1
      ? blockText(first).trim()
      : '';
  if (!title && firstH1) title = firstH1;
  if (title && firstH1 && title === firstH1) blocks = blocks.slice(1);
  if (!title) title = file.name.replace(/\.[^.]+$/, '').trim();

  const summary = (sourceSummary || firstParagraphText(blocks)).replace(/\s+/g, ' ').slice(0, 80);

  // 图片：外链/data: 落盘，/media 直接用；顺带补上真实宽高，避免渲染时按 16:9 占位
  const imageReport = await processImages(blocks);
  blocks = blocks.filter((b) => !(b?.type === BlockElementType.IMAGE_BLOCK && !b?.attrs?.url));

  if (blocks.length === 0) {
    blocks.push(makeParagraph(''));
  }
  // 末尾是图片这类 void 块时补一个空段落，否则打开文档光标没有落点
  if (blocks[blocks.length - 1]?.type === BlockElementType.IMAGE_BLOCK) {
    blocks.push(makeParagraph(''));
  }

  const finalTitle = uniqueTitle(title || '未命名文档');
  const content = [makeHeadingTitle(finalTitle), ...blocks] as Descendant[];

  if (imageReport.failed > 0) {
    notes.push(`${imageReport.failed} 张图片下载失败，已保留原始地址或忽略`);
  }
  if (messages.length > 0) {
    notes.push('Word 中的字体、颜色、版式、公式、文本框等内容不在支持范围内，已忽略');
  }

  const article = await createArticle({ title: finalTitle, summary, content });
  return { article, blocks: blocks.length, images: imageReport, notes };
}

/* ------------------------------ Markdown ------------------------------ */

interface ParsedHtml {
  html: string;
  sourceTitle: string;
  sourceSummary: string;
  notes: string[];
  messages: string[];
}

async function parseMarkdown(file: File): Promise<ParsedHtml> {
  let text = await file.text();
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!text.trim()) throw new Error('文件内容为空');

  const { data, body } = splitFrontMatter(text);
  if (!body.trim()) throw new Error('Markdown 正文为空');

  const notes: string[] = [];
  // 单文件导入没有「文件所在目录」这个上下文，相对路径图片无法定位
  const relativeImages = body.match(/!\[[^\]]*]\((?!https?:\/\/|data:|\/media\/)[^)\s]+/gi);
  if (relativeImages?.length) {
    notes.push(`${relativeImages.length} 张相对路径图片无法定位，已忽略`);
  }
  if (data.category || data.tags) {
    notes.push('front matter 中的分类/标签未导入，可在文章里手动设置');
  }

  const { markdownToHtml } = await import('@/editor-extensions/markdown');
  const html = await markdownToHtml(body);
  return {
    html,
    sourceTitle: data.title || '',
    sourceSummary: data.summary || data.description || '',
    notes,
    messages: [],
  };
}

/** 只解析最简单的 YAML front matter（key: value），够放 title / summary 即可 */
function splitFrontMatter(src: string): { data: Record<string, string>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!match) return { data: {}, body: src };

  const data: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) data[key] = value;
  }
  return { data, body: src.slice(match[0].length) };
}

/* -------------------------------- Word -------------------------------- */

async function convertDocx(file: File): Promise<ParsedHtml> {
  if (file.size > 15 * 1024 * 1024) throw new Error('Word 文件不能超过 15MB');

  const res = await fetch('/api/import/docx', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      // 文件名只用于错误提示，服务端不会拿它拼路径
      'X-Filename': encodeURIComponent(file.name || 'document.docx'),
    },
    body: file,
  });

  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* 非 JSON 响应，保留状态码信息 */
    }
    throw new Error(message);
  }

  const data = (await res.json()) as { html?: string; messages?: string[] };
  if (!data.html) throw new Error('Word 文档里没有可导入的内容');
  return {
    html: data.html,
    sourceTitle: '',
    sourceSummary: '',
    notes: [],
    messages: Array.isArray(data.messages) ? data.messages : [],
  };
}

/* ------------------------------ 图片处理 ------------------------------ */

/** 逐张处理图片块：本地化地址 + 补宽高；单张失败不阻断整篇导入 */
async function processImages(blocks: any[]): Promise<{ total: number; failed: number }> {
  const targets: any[] = [];
  const walk = (node: any): void => {
    if (!node) return;
    if (node.type === BlockElementType.IMAGE_BLOCK && node.attrs?.url) {
      targets.push(node);
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  blocks.forEach(walk);

  let failed = 0;
  await mapLimit(targets, 3, async (node) => {
    const attrs = node.attrs as Record<string, any>;
    const original = String(attrs.url || '');
    try {
      const url = isLocalizable(original) ? await localizeImage(original, attrs.name) : original;
      attrs.url = url;
      const size = await measureImage(url);
      if (size) {
        const width = Math.min(size.width, MAX_DISPLAY_WIDTH);
        attrs.width = width;
        attrs.height = Math.max(1, Math.round((width / Math.max(size.width, 1)) * size.height));
      }
    } catch (err) {
      failed += 1;
      console.warn('[import] 图片处理失败：', err);
      // data: 图片不能留在正文里（会把 base64 写进 JSON），直接清空交给上层过滤
      if (/^data:/i.test(original)) attrs.url = '';
    }
  });

  return { total: targets.length, failed };
}

const isLocalizable = (url: string): boolean => isHttpUrl(url) || isDataImageUrl(url);

async function localizeImage(url: string, name?: string): Promise<string> {
  if (isDataImageUrl(url)) {
    const blob = await (await fetch(url)).blob();
    if (!/^image\//i.test(blob.type)) throw new Error('不是有效的图片');
    const ext = EXT_BY_MIME[blob.type] || '.png';
    const file = new File([blob], name || `import-${Date.now()}${ext}`, { type: blob.type });
    const uploaded = await uploadBinary(file, 'images');
    return uploaded.path;
  }
  const remote = await uploadRemoteImage(url, name);
  return remote.path;
}

/** 读图片自然尺寸；远端图 8 秒不返回就放弃，避免导入卡住 */
function measureImage(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 8000);
    const done = (value: { width: number; height: number } | null) => {
      window.clearTimeout(timer);
      resolve(value);
    };
    img.onload = () =>
      done(img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => done(null);
    img.src = url;
  });
}

/* ------------------------------ 通用工具 ------------------------------ */

function blockText(node: any): string {
  if (typeof node?.text === 'string') return node.text;
  if (Array.isArray(node?.children)) return node.children.map(blockText).join('');
  return '';
}

function firstParagraphText(blocks: any[]): string {
  const paragraph = blocks.find((b) => b?.type === BlockElementType.PARAGRAPH);
  return paragraph ? blockText(paragraph).trim() : '';
}

function makeParagraph(text: string) {
  return {
    type: BlockElementType.PARAGRAPH,
    id: uuidv4(),
    attrs: {},
    children: [{ text }],
  };
}

/** 文档大标题块：编辑器约定每篇正文顶部必须有一个 */
function makeHeadingTitle(title: string) {
  return {
    type: BlockElementType.HEADING_TITLE,
    id: uuidv4(),
    attrs: { author: '青柠脉动', date: new Date().toISOString().slice(0, 10) },
    children: [{ text: title }],
  };
}

/** 标题重名时自动加序号，避免后端 409 直接失败 */
function uniqueTitle(title: string): string {
  const taken = new Set(getDataState().articles.map((a) => a.title));
  if (!taken.has(title)) return title;
  let i = 2;
  while (taken.has(`${title} (${i})`)) i += 1;
  return `${title} (${i})`;
}

/** 限制并发的 map：图片下载走它，避免一次开十几个请求 */
async function mapLimit<T>(list: T[], limit: number, task: (item: T) => Promise<void>) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (cursor < list.length) {
      const index = cursor;
      cursor += 1;
      await task(list[index]);
    }
  });
  await Promise.all(workers);
}
