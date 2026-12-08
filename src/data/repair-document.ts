// 文档结构检查与修复
//
// 只处理「会让 Slate 渲染失败」的结构问题：
// - 元素缺少 children / children 为 null / 不是数组 / 为空数组
// - 文本节点缺少 text
// - 缺少 id、id 重复
// - 标题级别非法
//
// 不会尝试恢复已经不在 JSON 里的文字，也不会改动正常的节点（结构共享，未修改的子树直接复用）。
import type { Descendant } from 'slate';
import { BlockElementType as T } from '@/enums';

export interface RepairIssue {
  /** 人类可读的位置，例如「正文 › 块 2（表格） › 行 1 › 格 1」 */
  path: string;
  /** 发现的问题 */
  problem: string;
  /** 修复方式 */
  fix: string;
}

export interface RepairResult {
  content: Descendant[];
  issues: RepairIssue[];
}

interface RepairContext {
  issues: RepairIssue[];
  ids: Set<string>;
  seq: number;
}

const TYPE_LABELS: Partial<Record<string, string>> = {
  [T.HEADING_TITLE]: '文档标题',
  [T.PARAGRAPH]: '段落',
  [T.HEADING]: '标题',
  [T.BLOCKQUOTE]: '引用',
  [T.HINT_BLOCK]: '提示块',
  [T.CODE_BLOCK]: '代码块',
  [T.CODE_LINE]: '代码行',
  [T.LIST_ITEM]: '列表项',
  [T.NUMBERED_LIST]: '有序列表',
  [T.BULLETED_LIST]: '无序列表',
  [T.TODO_LIST]: '任务',
  [T.IMAGE_BLOCK]: '图片',
  [T.DIVIDER]: '分割线',
  [T.TABLE]: '表格',
  [T.TABLE_ROW]: '表格行',
  [T.TABLE_CELL]: '单元格',
  [T.DRAWIO]: '流程图',
  [T.FORMULA]: '公式',
  [T.MENTION]: '提及',
  [T.FILE_BLOCK]: '附件',
  [T.VIDEO_BLOCK]: '视频',
  [T.COUNTDOWN]: '倒计时',
  [T.COLUMN_GROUP]: '分栏组',
  [T.COLUMN]: '分栏',
  [T.CALENDAR]: '日历',
  [T.TIMELINE]: '时间轴',
  [T.CHART]: '图表',
  [T.EMBED]: '嵌入内容',
  [T.DRAWBOARD]: '画板',
};

/**
 * 检查并修复一篇文档。
 * - issues 为空：内容健康，content 原样返回（同一个数组引用）
 * - issues 非空：content 是修复后的新树，可以直接保存
 */
export function repairDocument(input: unknown): RepairResult {
  const ctx: RepairContext = { issues: [], ids: new Set(), seq: 0 };

  if (!Array.isArray(input)) {
    ctx.issues.push({
      path: '正文',
      problem: '正文不是数组',
      fix: '替换为一个空段落',
    });
    return { content: [makeParagraph(ctx)] as Descendant[], issues: ctx.issues };
  }

  const content = repairList(input, '正文', '块', ctx, true);
  return { content: content as Descendant[], issues: ctx.issues };
}

/* ------------------------------ 遍历 ------------------------------ */

function repairList(
  list: any[],
  base: string,
  itemLabel: string,
  ctx: RepairContext,
  topLevel: boolean,
): any[] {
  let changed = false;
  const out = list.map((raw, index) => {
    const path = `${base} › ${itemLabel} ${index + 1}`;
    const result = repairNode(raw, path, ctx, 0);
    let node = result.node;

    // 顶层必须是元素；顶层文本节点会被 Slate 直接拒绝
    if (topLevel && !isElementNode(node)) {
      ctx.issues.push({
        path,
        problem: '顶层是文本节点，不是块',
        fix: '包成一个段落',
      });
      node = makeParagraph(ctx, [node]);
      result.changed = true;
    }

    if (result.changed) changed = true;
    return node;
  });

  return changed ? out : list;
}

function repairNode(
  raw: any,
  path: string,
  ctx: RepairContext,
  depth: number,
): { node: any; changed: boolean } {
  if (depth > 100) {
    ctx.issues.push({
      path,
      problem: '嵌套超过 100 层',
      fix: '截断为一个空段落',
    });
    return { node: makeParagraph(ctx), changed: true };
  }

  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    ctx.issues.push({
      path,
      problem: '节点不是对象',
      fix: '替换为一个空段落',
    });
    return { node: makeParagraph(ctx), changed: true };
  }

  // 正常文本节点
  if (isTextNode(raw)) return { node: raw, changed: false };

  // 坏文本节点：没有 type，但带 text 字段
  if (!raw.type && 'text' in raw) {
    const text = raw.text == null ? '' : String(raw.text);
    ctx.issues.push({
      path,
      problem: '文本节点的 text 不是字符串',
      fix: '转成字符串',
    });
    return { node: { ...raw, text }, changed: true };
  }

  const type = typeof raw.type === 'string' ? raw.type : '';
  if (!type) {
    const text = extractText(raw);
    ctx.issues.push({
      path,
      problem: '节点缺少 type',
      fix: text ? '转成包含原文的段落' : '替换为一个空段落',
    });
    return { node: makeParagraph(ctx, text ? [{ text }] : undefined), changed: true };
  }

  let node: any = raw;
  let changed = false;
  const patch = (value: Record<string, any>) => {
    if (!changed) {
      node = { ...raw };
      changed = true;
    }
    Object.assign(node, value);
  };
  const label = TYPE_LABELS[type] || type;

  // id：缺失、非字符串、重复都重新生成
  const id = raw.id;
  if (typeof id !== 'string' || !id || ctx.ids.has(id)) {
    ctx.issues.push({
      path: `${path}（${label}）`,
      problem: !id ? '缺少 id' : ctx.ids.has(id) ? 'id 重复' : 'id 不是字符串',
      fix: '生成新的 id',
    });
    patch({ id: nextId(ctx) });
  }
  ctx.ids.add(node.id);

  // attrs 只在类型明显错误时兜底，缺省是允许的
  if (raw.attrs != null && (typeof raw.attrs !== 'object' || Array.isArray(raw.attrs))) {
    ctx.issues.push({
      path: `${path}（${label}）`,
      problem: 'attrs 不是对象',
      fix: '重置为空对象',
    });
    patch({ attrs: {} });
  }

  // 标题级别
  if (type === T.HEADING) {
    const attrs = node.attrs && typeof node.attrs === 'object' ? node.attrs : {};
    const level = Number(attrs.level);
    if (!Number.isInteger(level) || level < 1 || level > 6) {
      const fixed = Number.isFinite(level) ? Math.min(6, Math.max(1, Math.round(level))) : 1;
      ctx.issues.push({
        path: `${path}（${label}）`,
        problem: `标题级别非法（${String(attrs.level)}）`,
        fix: `改为 ${fixed}`,
      });
      patch({ attrs: { ...attrs, level: fixed } });
    }
  }

  // children
  const children = raw.children;
  if (!Array.isArray(children)) {
    ctx.issues.push({
      path: `${path}（${label}）`,
      problem: children == null ? 'children 缺失或为 null' : 'children 不是数组',
      fix: '补上最小合法子节点',
    });
    patch({ children: defaultChildren(type, ctx) });
  } else if (children.length === 0) {
    ctx.issues.push({
      path: `${path}（${label}）`,
      problem: 'children 为空',
      fix: '补上最小合法子节点',
    });
    patch({ children: defaultChildren(type, ctx) });
  } else {
    const repairedChildren = repairList(
      children,
      `${path}（${label}）`,
      childLabel(type),
      ctx,
      false,
    );
    if (repairedChildren !== children) patch({ children: repairedChildren });
  }

  return { node, changed };
}

/* ------------------------------ 节点工厂 ------------------------------ */

function defaultChildren(type: string, ctx: RepairContext): any[] {
  switch (type) {
    case T.TABLE:
      return [makeElement(T.TABLE_ROW, [makeTableCell(ctx)], ctx)];
    case T.TABLE_ROW:
      return [makeTableCell(ctx)];
    case T.TABLE_CELL:
      return [makeParagraph(ctx)];
    case T.COLUMN_GROUP:
      return [makeElement(T.COLUMN, [makeParagraph(ctx)], ctx)];
    case T.COLUMN:
      return [makeParagraph(ctx)];
    case T.CODE_BLOCK:
      return [makeElement(T.CODE_LINE, [{ text: '' }], ctx)];
    default:
      // 绝大多数块（段落、标题、图片、画板等）都允许一个空文本子节点
      return [{ text: '' }];
  }
}

function makeTableCell(ctx: RepairContext): any {
  return makeElement(T.TABLE_CELL, [makeParagraph(ctx)], ctx);
}

function makeElement(type: string, children: any[], ctx: RepairContext): any {
  return { type, id: nextId(ctx), attrs: {}, children };
}

function makeParagraph(ctx: RepairContext, children?: any[]): any {
  return { type: T.PARAGRAPH, id: nextId(ctx), children: children ?? [{ text: '' }] };
}

/* ------------------------------ 工具 ------------------------------ */

function isTextNode(node: any): boolean {
  return typeof node?.text === 'string' && !node?.type;
}

function isElementNode(node: any): boolean {
  return typeof node?.type === 'string' && Array.isArray(node?.children);
}

function extractText(node: any): string {
  if (typeof node?.text === 'string') return node.text;
  if (Array.isArray(node?.children)) return node.children.map(extractText).join('');
  return '';
}

function childLabel(type: string): string {
  if (type === T.TABLE) return '行';
  if (type === T.TABLE_ROW) return '格';
  if (type === T.COLUMN_GROUP) return '栏';
  if (type === T.CODE_BLOCK) return '代码行';
  return '子项';
}

function nextId(ctx: RepairContext): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  ctx.seq += 1;
  return `repair-${Date.now()}-${ctx.seq}`;
}
