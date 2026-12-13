// 段落自动缩进（首行缩进两字）
//
// 数据字段：文本类块 attrs.autoIndent（开启时存 true，关闭时删除字段）
// 表现：开启后首行按 2em 缩进（中文即两个字），并忽略 attrs.indent 的左侧缩进；
//       关闭后恢复原有 indent / 手动空格的表现。
import { Editor, Node, Path, Transforms } from 'slate';
import { BlockElementType } from '@/enums';

/** 自动缩进量：2em 即两个中文字符宽 */
export const AUTO_INDENT_EM = '2em';

/** 支持自动缩进的文本类块（容器类块由内部文本块各自控制） */
const AUTO_INDENTABLE_TYPES: BlockElementType[] = [
  BlockElementType.PARAGRAPH,
  BlockElementType.HEADING,
  BlockElementType.TODO_LIST,
  BlockElementType.LIST_ITEM,
];

/** 判断块类型是否支持自动缩进 */
export const isAutoIndentable = (type?: string | null): boolean =>
  !!type && AUTO_INDENTABLE_TYPES.includes(type as BlockElementType);

/** 块是否已开启自动缩进 */
export const hasAutoIndent = (element: any): boolean => element?.attrs?.autoIndent === true;

/** 切换指定块的自动缩进。返回是否发生了改动 */
export const toggleBlockAutoIndent = (editor: Editor, path: Path): boolean => {
  if (!path) return false;
  const node = Node.get(editor, path) as any;
  if (!isAutoIndentable(node?.type)) return false;

  const attrs = { ...(node.attrs || {}) };
  if (attrs.autoIndent) delete attrs.autoIndent;
  else attrs.autoIndent = true;

  Transforms.setNodes(editor, { attrs } as any, { at: path });
  return true;
};
