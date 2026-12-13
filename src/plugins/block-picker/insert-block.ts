// 在「块级」位置插入节点。
//
// 背景：slate 的 Transforms.insertNodes(editor, node) 若当前光标在段落内部，
// 会把块级节点（表格/分栏）插成段落的子节点，随后被结构守卫/归一化清掉，
// 表现为「点菜单没反应」。斜杠菜单必须先把目标块换成/后面接上新块。
import { Editor, Element, Node, Transforms } from 'slate';
import type { Element as SlateElement } from 'slate';
import { ReactEditor } from 'slate-react';

/** 目标块是否为空块（只有一个空文本子节点） */
const isEmptyBlock = (editor: Editor, path: number[]): boolean => {
  try {
    const node = Node.get(editor, path);
    if (!Element.isElement(node)) return false;
    const children = node.children as Array<{ text?: string }>;
    return (
      children.length === 1 &&
      typeof children[0]?.text === 'string' &&
      children[0].text.trim() === ''
    );
  } catch {
    return false;
  }
};

/**
 * 目标块在删除 "/query" 之后可能已被合并/移除，路径会失效。
 * 失效时退回「当前光标所在顶层块」，再兜底文档最后一个块。
 */
const resolveBlockPath = (editor: Editor, blockPath: number[]): number[] => {
  if (Node.has(editor, blockPath)) return blockPath;
  const sel = editor.selection;
  if (sel) {
    try {
      const top = [Editor.path(editor, sel.focus)[0]];
      if (Node.has(editor, top)) return top;
    } catch {
      /* 光标路径不可用，走兜底 */
    }
  }
  return [Math.max(0, (editor.children?.length ?? 1) - 1)];
};

/**
 * 把 node 插入到 blockPath 处：
 *  - 目标块为空 → 原地替换（避免留下空行）；
 *  - 目标块有内容 → 插到它后面，保留原文字。
 */
export const insertBlockAt = (editor: Editor, rawPath: number[], node: SlateElement): number[] => {
  const blockPath = resolveBlockPath(editor, rawPath);
  const empty = isEmptyBlock(editor, blockPath);
  const at = empty ? blockPath : [...blockPath.slice(0, -1), blockPath[blockPath.length - 1] + 1];

  Editor.withoutNormalizing(editor, () => {
    if (empty) Transforms.removeNodes(editor, { at: blockPath });
    Transforms.insertNodes(editor, node, { at });
  });

  try {
    Transforms.select(editor, Editor.start(editor, at));
    ReactEditor.focus(editor);
  } catch {
    /* 插入后选区不可用时忽略 */
  }
  return at;
};
