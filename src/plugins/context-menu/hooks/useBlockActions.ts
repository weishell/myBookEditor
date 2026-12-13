// 块级操作：复制/剪切/删除/评论、菜单动作分发、在下方插入各种块。
import { Editor, Node, Range, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import { copyBlockToClipboard } from '@/utils/clipboard';
import { BlockElementType, LilistType } from '@/enums';
import { createBlockNode } from '@/plugins/block-picker';
import { openAndInsertImages } from '@/plugins/image/uploadImage';
import { openAndInsertMedia } from '@/plugins/media/uploadMedia';
import { convertDocBarBlock, type DocBarConvertTarget } from '@/plugins/docbar/docbar-commands';
import { getLilist, sortLilist } from '@/plugins/lilist';

interface Params {
  editor: Editor;
  getTargetPath: () => number[] | undefined;
  getCaretBlockPath: () => number[] | undefined;
  isEmptyLine: (path: number[]) => boolean;
  isTargetEmptyParagraph: boolean;
  closeAfterAction: () => void;
  setInsertOpen: (open: boolean) => void;
  createFromSelection: () => void;
  /** 图表走两步式插入，由 useChartInsert 接管 */
  onChartStart: (insertPath: number[]) => void;
  /** 内嵌网页走弹框式插入，由 useEmbedInsert 接管 */
  onEmbedStart: (insertPath: number[]) => void;
}

export const useBlockActions = ({
  editor,
  getTargetPath,
  getCaretBlockPath,
  isEmptyLine,
  isTargetEmptyParagraph,
  closeAfterAction,
  setInsertOpen,
  createFromSelection,
  onChartStart,
  onEmbedStart,
}: Params) => {
  // 复制：选中块并写入系统剪贴板（不直接插入）。
  // 真正的"粘贴"由 editor.insertFragment 处理（解析 x-slate-fragment、逐层重生成 id）。
  const handleCopy = () => {
    const path = getTargetPath();
    if (!path) return;
    copyBlockToClipboard(editor, path);
  };

  /**
   * 删除指定路径的块。
   * 特例：被删的是有序列表（lilist.list_type === 'ol'）项时，删除后同 list_id
   * 后续项会因编号空缺而错位，必须用 sortLilist 触发一次组内重排。
   * 无序列表 / 普通段落删除后不涉及编号，无需重排。
   */
  const removeBlockAtPath = (path: number[]) => {
    const node = Node.get(editor, path) as any;
    const lilist = getLilist(node);
    const listId = lilist?.list_id;
    const isOrdered = lilist?.list_type === LilistType.OL;
    const deletedIndex = path[0];

    Editor.withoutNormalizing(editor, () => {
      Transforms.removeNodes(editor, { at: path });
      if (isOrdered && listId) {
        // children 数组中，被删位置之后的同 list_id 块要从 deletedIndex 重新编号
        sortLilist(editor, [listId], deletedIndex);
      }
    });
  };

  /** 把光标安置到被删块原本所处的位置（同下标的块，越界则取最后一个），避免删完丢失焦点 */
  const moveCaretToIndex = (index: number) => {
    try {
      const count = (editor.children || []).length;
      if (count === 0) return;
      const target = Math.min(Math.max(index, 0), count - 1);
      Transforms.select(editor, Editor.start(editor, [target]));
      ReactEditor.focus(editor);
    } catch {
      /* ignore */
    }
  };

  const handleDelete = () => {
    const path = getTargetPath();
    if (!path) return;

    // 文档只剩最后一个块时不能直接 remove（children 为空会让 Slate 抛错），
    // 这种情况把它替换成一个空段落，等价于"清空这一块"。
    if ((editor.children || []).length <= 1) {
      Editor.withoutNormalizing(editor, () => {
        Transforms.removeNodes(editor, { at: path });
        Transforms.insertNodes(
          editor,
          { type: BlockElementType.PARAGRAPH, children: [{ text: '' }] } as any,
          { at: [0] },
        );
      });
      moveCaretToIndex(0);
      return;
    }

    removeBlockAtPath(path);
  };

  /**
   * 剪切 = 复制到剪贴板 + 删除该块。
   * 先 await 复制结果：只有写剪贴板成功才删除，避免"复制失败还把内容删没了"的数据丢失。
   * 复制成功后删除原块，并把光标放回原位（否则块被删后编辑区会丢失焦点）。
   */
  const handleCut = async () => {
    const path = getTargetPath();
    if (!path) return;
    const index = path[0];
    const ok = await copyBlockToClipboard(editor, path);
    if (!ok) {
      console.warn('[ContextMenu] 剪切：写入剪贴板失败，已保留原内容');
      return;
    }
    removeBlockAtPath(path);
    moveCaretToIndex(index);
  };

  const handleMenuClick = (action: string) => {
    // 注意：点击菜单项后一律用 closeAfterAction 而不是 closeMenu。
    // closeMenu 是"延迟 200ms + 仅当鼠标不在菜单上才真关"，而点击时鼠标必定在菜单上，
    // 结果就是点了不关、要再点别处才消失（用户反馈的 bug）。
    if (action === 'copy') {
      handleCopy();
      closeAfterAction();
      return;
    }
    if (action === 'cut') {
      // handleCut 内部先 await 写剪贴板成功、再删除原块（复制失败则保留内容）
      void handleCut();
      closeAfterAction();
      return;
    }
    if (action === 'delete') {
      handleDelete();
      closeAfterAction();
      return;
    }

    const convertActions = new Set<string>([
      'text',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'h7',
      'h8',
      'h9',
      'numbered-list',
      'bulleted-list',
      'checkbox',
      'quote',
      'hint',
      'code-block',
    ]);
    if (convertActions.has(action)) {
      const targetPath = getTargetPath();
      if (targetPath) {
        convertDocBarBlock(editor, action as DocBarConvertTarget, targetPath);
      }
      closeAfterAction();
      return;
    }

    console.warn(action);
    closeAfterAction();
  };

  // 评论：选中整块文字 → 交给行内评论（与 FloatBar 的评论按钮同一套逻辑）
  const handleComment = () => {
    const p = getTargetPath();
    closeAfterAction();
    if (!p) return;
    try {
      const range = Editor.range(editor, p);
      if (Range.isCollapsed(range)) return; // 空块无可评论内容
      Transforms.select(editor, range);
      ReactEditor.focus(editor);
    } catch {
      /* ignore */
    }
    createFromSelection();
  };

  // list-item 的父容器是列表：在父列表之后插入，避免破坏列表结构
  const getInsertPathAfter = (path: number[]): number[] => {
    const node = Node.get(editor, path) as any;
    if (node?.type === BlockElementType.LIST_ITEM) {
      for (let i = path.length - 2; i >= 0; i--) {
        const parent = Node.get(editor, path.slice(0, i + 1)) as any;
        if (
          parent?.type === BlockElementType.BULLETED_LIST ||
          parent?.type === BlockElementType.NUMBERED_LIST
        ) {
          const parentPath = path.slice(0, i + 1);
          return [...parentPath.slice(0, -1), parentPath[parentPath.length - 1] + 1];
        }
      }
    }
    return [...path.slice(0, -1), path[path.length - 1] + 1];
  };

  // 在目标块下方插入新块并聚焦
  const handleInsertBlock = (
    type: BlockElementType,
    options?: { level?: number; columns?: number; rows?: number },
  ) => {
    // 锚点选择：
    //  - 空段落（DocBar「+」直接插入）：原地顶替悬停的这个空行，不受别处光标干扰；
    //  - 其它块：光标若在空行则以该空行为锚，否则以悬停块为锚（保留「在下方插入」直觉），
    //    兜底光标块。
    let anchorPath: number[] | undefined;
    if (isTargetEmptyParagraph) {
      anchorPath = getTargetPath();
    } else {
      const caretPath = getCaretBlockPath();
      anchorPath = (caretPath && isEmptyLine(caretPath) ? caretPath : getTargetPath()) ?? caretPath;
    }
    if (!anchorPath) return;
    // 锚点若是空行 → 直接替换该空行（复杂插件原地顶替，不留空行）；否则插入到目标块下方。
    const isAnchorEmpty = isEmptyLine(anchorPath);
    const insertPath = isAnchorEmpty ? anchorPath : getInsertPathAfter(anchorPath);
    if (isAnchorEmpty) {
      Transforms.removeNodes(editor, { at: anchorPath });
    }
    // 图片走文件选择 + 本地预览 + 模拟进度（无后端，见 uploadImage.ts）
    if (type === BlockElementType.IMAGE_BLOCK) {
      setInsertOpen(false);
      closeAfterAction();
      void openAndInsertImages(editor, insertPath);
      return;
    }
    // 文件/视频同样走上传（见 uploadMedia.ts），不再用占位链接
    if (type === BlockElementType.FILE_BLOCK || type === BlockElementType.VIDEO_BLOCK) {
      setInsertOpen(false);
      closeAfterAction();
      void openAndInsertMedia(
        editor,
        insertPath,
        type === BlockElementType.VIDEO_BLOCK ? 'video' : 'file',
      );
      return;
    }
    // 图表走两步式：先选类型，再进配置页，最后才插入
    if (type === BlockElementType.CHART) {
      setInsertOpen(false);
      closeAfterAction();
      onChartStart(insertPath);
      return;
    }
    // 内嵌网页走弹框式：先填网址，确定后才真正插入
    if (type === BlockElementType.EMBED) {
      setInsertOpen(false);
      closeAfterAction();
      onEmbedStart(insertPath);
      return;
    }
    Transforms.insertNodes(editor, createBlockNode(type, options), { at: insertPath });
    Transforms.select(editor, Editor.start(editor, insertPath));
    ReactEditor.focus(editor);
    setInsertOpen(false);
    closeAfterAction();
  };

  return {
    handleCopy,
    handleCut,
    handleDelete,
    handleMenuClick,
    handleComment,
    handleInsertBlock,
    getInsertPathAfter,
  };
};
