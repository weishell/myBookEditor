// 上下文菜单的目标块解析：按 element.id（DocBar 场景）或当前光标定位块，
// 并判断是否为空段落（DocBar 的「+」需要直接铺开插入面板）。
import { Editor, Element, Node } from 'slate';
import { BlockElementType } from '@/enums';

export const useTargetBlock = (editor: Editor, targetId: string | null) => {
  // DocBar 场景：按 element.id 直接遍历 Slate 文档树找路径
  const getTargetPath = (): number[] | undefined => {
    if (!targetId) return undefined;
    const entries = Array.from(Editor.nodes(editor, { at: [] }));
    for (const [node, path] of entries) {
      if (Element.isElement(node) && (node as any).id === targetId) {
        return path;
      }
    }
    return undefined;
  };

  // 取当前光标（选区）所在的块路径。「在下方插入」应锚定光标所在处，
  // 否则当光标在一个空行、而鼠标却悬停在它上方某块时，新块会错落到光标上方。
  const getCaretBlockPath = (): number[] | undefined => {
    const { selection } = editor;
    if (!selection) return undefined;
    try {
      const entry = Editor.above(editor, {
        at: selection,
        match: (n) => Element.isElement(n) && Editor.isBlock(editor, n),
      });
      return entry?.[1];
    } catch {
      return undefined;
    }
  };

  // 判断某块是否为空行（只有一个空文本子节点）
  const isEmptyLine = (p: number[]): boolean => {
    try {
      const node = Node.get(editor, p) as any;
      if (!Element.isElement(node)) return false;
      const children = (node as any).children ?? [];
      if (children.length !== 1) return false;
      return !!(children[0] && children[0].text === '');
    } catch {
      return false;
    }
  };

  const targetPath = getTargetPath();
  const targetNode = targetPath ? (Node.get(editor, targetPath) as any) : null;

  // 空段落：DocBar 图标是「+」。此时不弹整个块操作菜单，而是直接把「插入块 / 插件」
  // 面板（BlockTypePicker，含流程图、画板等）铺开，选中即在空行原地插入。
  // 注意要排除挂了 lilist 的空列表项 —— 列表项的 DocBar 图标是列表图标而非「+」。
  const isTargetEmptyParagraph =
    !!targetNode &&
    !!targetPath &&
    targetNode.type === BlockElementType.PARAGRAPH &&
    !targetNode.attrs?.lilist &&
    isEmptyLine(targetPath);

  return {
    getTargetPath,
    getCaretBlockPath,
    isEmptyLine,
    targetPath,
    targetNode,
    isTargetEmptyParagraph,
  };
};
