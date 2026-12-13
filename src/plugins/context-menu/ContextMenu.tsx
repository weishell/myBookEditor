// 右键 / DocBar 拖拽按钮触发的上下文菜单
//
// 字体选择用 antd Popover 做二级菜单（右侧弹出），
// Popover 打开时同步 setHoveringMenu(true) 防止主菜单 200ms 后自动关闭。
// 非空文本块 hover 时显示浮动工具栏（DocBar）。
// 「在下方插入」对任意块类型均可用，点击切换到块类型选择面板。
// 空段落（DocBar 图标为「+」）例外：直接铺开块类型选择面板，选中即原地插入，
// 省去「在下方插入」这一步（便于直接放流程图 / 画板等插件）。
//
// 本文件只做组装：目标块解析、块类型工具区、格式面板、图表/内嵌流程、块操作
// 分别拆到 hooks/ 与同级组件，便于单独维护。

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSlateStatic } from 'slate-react';
import { Popover } from 'antd';
import { Editor, Element, Node, Range, Transforms } from 'slate';
import { useMenu } from '@/plugins/menu-context';
import { setBlockFont } from '@/plugins/font';
import { setBlockAlignment, getBlockAlign, type TextAlignValue } from '@/utils/alignment';
import { setBlockIndent, getIndent, isIndentable } from '@/utils/indent';
import { isAutoIndentable, toggleBlockAutoIndent } from '@/utils/auto-indent';
import { BlockElementType, LilistType } from '@/enums';
import { BlockTypePicker } from '@/plugins/block-picker';
import {
  type DocBarConvertTarget,
  CONVERTIBLE_BLOCK_TYPES,
} from '@/plugins/docbar/docbar-commands';
import { getLilist, sortLilist } from '@/plugins/lilist';
import { hasConvertibleDocRefs, convertDocRefsInBlock } from '@/plugins/mention';
import { setColor, setBackgroundColor } from '@/plugins/marks';
import { useInlineComments } from '@/plugins/inline-comment';
import {
  CommentIcon,
  CopyIcon,
  GlobeIcon,
  PlusIcon,
  ScissorsIcon,
  TrashIcon,
} from '@/components/icons/lineIcons';
import { useTargetBlock } from './hooks/useTargetBlock';
import { useChartInsert } from './hooks/useChartInsert';
import { useEmbedInsert } from './hooks/useEmbedInsert';
import { useBlockActions } from './hooks/useBlockActions';
import { useMenuShell } from './hooks/useMenuShell';
import { BlockTypeToolbar } from './BlockTypeToolbar';
import { TextFormatPanels } from './TextFormatPanels';
import styles from './ContextMenu.module.less';

// 类型转换按钮对"可转换块"启用；其余按钮按当前实现状态保持禁用。
// 'delete' 也归入转换类条件：可转换块（PARAGRAPH/HEADING/BLOCKQUOTE/TODO_LIST/CODE_BLOCK）
// 都可以被用户删除。
const CONVERT_ACTIONS = [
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
  'code-block',
];

/**
 * 结构性子块不能整块删（删了表格 / 分栏会残缺），其余块都允许删。
 * 之前只有「可转换块」能删，导致图片 / 视频 / 文件块根本删不掉。
 */
const UNREMOVABLE_BLOCK_TYPES: string[] = [
  BlockElementType.TABLE_ROW,
  BlockElementType.TABLE_CELL,
  BlockElementType.COLUMN,
  BlockElementType.CODE_LINE,
  BlockElementType.LIST_ITEM,
];

export const ContextMenu = () => {
  // 注意：这里刻意不取 closeMenu —— 它是"延迟 200ms + 仅当鼠标不在菜单上才真关"的
  // 语义，用来做"鼠标移开自动关闭"。点击菜单项一律走 forceCloseMenu（见 closeAfterAction）。
  const { visible, position, forceCloseMenu, setHoveringMenu, targetId } = useMenu();
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const editor = useSlateStatic();
  // 行内评论：菜单里的「评论」= 先选中整块文字，再复用 FloatBar 同款的 createFromSelection。
  // 注意：本组件必须渲染在 InlineCommentProvider 内部（见 core/index.tsx）。
  const { createFromSelection } = useInlineComments();

  // 目标块解析（DocBar 按 id，普通右键按光标）
  const {
    getTargetPath,
    getCaretBlockPath,
    isEmptyLine,
    targetPath,
    targetNode,
    isTargetEmptyParagraph,
  } = useTargetBlock(editor, targetId);

  const [fontOpen, setFontOpen] = useState(false);
  const [insertOpen, setInsertOpen] = useState(false);
  const [indentOpen, setIndentOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  // 应用对齐/缩进后触发重渲染，让子面板读取到更新后的块 attrs（高亮/禁用态实时刷新）
  const [, setFormatTick] = useState(0);

  /**
   * 点击菜单项后的收尾：立即关闭菜单 + 清 hovering 标记。
   *
   * 为什么不能直接 forceCloseMenu 了事：菜单被卸载后它的 onMouseLeave 不会再触发，
   * hoveringMenu 会残留 true，而 DocBar 的"鼠标离开后 200ms 自动关闭"逻辑依赖它，
   * 残留会让下次自动关闭失效。所以这里顺手置 false。
   */
  const closeAfterAction = () => {
    setHoveringMenu(false);
    forceCloseMenu();
  };

  // 图表 / 内嵌网页的插入流程（portal 弹框，主菜单关闭后仍可渲染）
  const chart = useChartInsert(editor);
  const embed = useEmbedInsert(editor);

  const { handleMenuClick, handleComment, handleInsertBlock, getInsertPathAfter } = useBlockActions(
    {
      editor,
      getTargetPath,
      getCaretBlockPath,
      isEmptyLine,
      isTargetEmptyParagraph,
      closeAfterAction,
      setInsertOpen,
      createFromSelection,
      onChartStart: chart.start,
      onEmbedStart: embed.start,
    },
  );

  // 位置自适应 + 滚轮不穿透页面
  useMenuShell({ visible, position, menuRef });

  // 菜单关闭时重置内部状态
  useEffect(() => {
    if (!visible) {
      setFontOpen(false);
      setInsertOpen(false);
      setIndentOpen(false);
      setColorOpen(false);
    }
  }, [visible]);

  // 当前目标块的状态
  const targetAttrs = targetNode?.attrs;
  const targetType = targetNode?.type;
  const targetLilist = targetAttrs?.lilist;

  const isConvertibleBlock = !!targetNode && CONVERTIBLE_BLOCK_TYPES.includes(targetNode.type);

  /**
   * 是否文本类块（段落 / 标题 / 引用 / 提示 / 待办 / 代码）。
   * 图片、视频、文件、画板、流程图这类「整块型」块没有文字格式可调，
   * 菜单里就不该出现标题、列表、字体、颜色、缩进这些项 —— 是隐藏，不是置灰。
   */
  const isTextualBlock = !!targetNode && CONVERTIBLE_BLOCK_TYPES.includes(targetNode.type);

  const canRemoveBlock = !!targetNode && !UNREMOVABLE_BLOCK_TYPES.includes(targetNode.type);

  const DISABLED_ACTIONS = [
    'code',
    // 文本格式转换只对文本块有意义（非文本块这些按钮已隐藏，这里留作兜底）
    ...(!isConvertibleBlock ? CONVERT_ACTIONS : []),
    // 剪切 = 复制 + 删除，所以能否剪切跟能否删除保持一致
    ...(!canRemoveBlock ? ['cut', 'delete'] : []),
  ];

  // 当前目标块的"激活态"判定：基于 hover 块的 type + attrs 独立判断，
  // 每个按钮各算各的，自然支持多 active 并存（典型场景：H3 段落挂有序列表
  // → H3 和「有序列表」两个按钮同时蓝底高亮；图2 红框标注）。
  const isConvertActive = (action: DocBarConvertTarget): boolean => {
    if (!targetNode) return false;
    switch (action) {
      case 'text':
        return targetType === BlockElementType.PARAGRAPH && !targetLilist;
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
      case 'h7':
      case 'h8':
      case 'h9': {
        const level = Number(action.slice(1));
        return targetType === BlockElementType.HEADING && targetAttrs?.level === level;
      }
      case 'numbered-list':
        return !!targetLilist && targetLilist.list_type === LilistType.OL;
      case 'bulleted-list':
        return !!targetLilist && targetLilist.list_type === LilistType.UL;
      case 'checkbox':
        return targetType === BlockElementType.TODO_LIST;
      case 'quote':
        return targetType === BlockElementType.BLOCKQUOTE;
      case 'hint':
        return targetType === BlockElementType.HINT_BLOCK;
      case 'code-block':
        return targetType === BlockElementType.CODE_BLOCK;
      default:
        return false;
    }
  };

  // 字体选择回调：DocBar 场景只改当前 hover 的块
  const handleFontChange = (fontFamily: string) => {
    const targetPath = getTargetPath();
    setBlockFont(editor, fontFamily, targetPath);
    setFontOpen(false);
    closeAfterAction();
  };

  // 对齐/缩进：作用于当前 hover 的块，应用后保持子面板展开，便于连续调整
  const handleAlign = (align: TextAlignValue) => {
    const p = getTargetPath();
    if (p) setBlockAlignment(editor, align, p);
    setFormatTick((t) => t + 1);
  };
  const handleIndent = (delta: number) => {
    const p = getTargetPath();
    if (p) {
      const changed = setBlockIndent(editor, p, delta);
      // 有序列表缩进会改变分组层级 → 必须重排序号（与 FloatBar 的缩进保持一致）
      const listId = getLilist(Node.get(editor, p) as any)?.list_id;
      if (changed && listId) sortLilist(editor, [listId]);
    }
    setFormatTick((t) => t + 1);
  };

  // 段落自动缩进：文本类块的「首行缩进两字」开关。
  // 开启后忽略该块的 indent 左边距；关闭后恢复原有缩进表现。
  // 不关菜单，方便连续观察开关状态。
  const handleToggleAutoIndent = () => {
    const p = getTargetPath();
    if (p) toggleBlockAutoIndent(editor, p);
    setFormatTick((t) => t + 1);
  };
  const autoIndentOn = targetAttrs?.autoIndent === true;

  // 颜色：菜单场景没有文字选区，按「整块文本」处理 ——
  // 临时把选区扩到整块 → 打 mark → 还原原选区，避免在正文里留下大段选中高亮。
  const applyColorToBlock = (mutate: () => void) => {
    const p = getTargetPath();
    if (!p) return;
    try {
      const range = Editor.range(editor, p);
      if (Range.isCollapsed(range)) return; // 空块没有可上色的文字，直接忽略
      const prev = editor.selection;
      Editor.withoutNormalizing(editor, () => {
        Transforms.select(editor, range);
        mutate();
      });
      if (prev) Transforms.select(editor, prev);
      else Transforms.collapse(editor, { edge: 'end' });
    } catch {
      /* 选区操作异常不影响已写入的 mark */
    }
  };

  const handleTextColorChange = (color: string | null) => {
    applyColorToBlock(() => setColor(editor, color));
  };
  const handleBackgroundColorChange = (color: string | null) => {
    applyColorToBlock(() => setBackgroundColor(editor, color));
  };

  // 子面板的当前值与可用态：文本类块才允许对齐/缩进
  const isTextFormatable = !!targetNode && isIndentable(targetNode.type);
  const currentAlign = getBlockAlign(targetNode);
  const currentIndent = getIndent(targetNode);

  if (!visible) {
    return (
      <>
        {chart.render()}
        {embed.render()}
      </>
    );
  }

  // 「在下方插入」对所有块类型始终可用（图片/表格/图表/空行等都能往下插）
  const canInsertBelow = !!targetNode && Element.isElement(targetNode);

  // 空段落：DocBar 的「+」直接把「插入块 / 插件」面板铺开（含流程图、画板等），
  // 选中即在空行原地插入 —— 不再先弹整个块操作菜单、也不需要再点一次「在下方插入」。
  if (isTargetEmptyParagraph) {
    return (
      <>
        {chart.render()}
        {embed.render()}
        <div className={styles.overlay} onClick={forceCloseMenu} />
        <div
          ref={menuRef}
          className={styles.menu}
          style={{ left: position.x, top: position.y }}
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => setHoveringMenu(true)}
          onMouseLeave={() => setHoveringMenu(false)}
        >
          <BlockTypePicker onSelect={handleInsertBlock} />
        </div>
      </>
    );
  }

  return (
    <>
      <div className={styles.overlay} onClick={forceCloseMenu} />
      <div
        ref={menuRef}
        className={styles.menu}
        style={{ left: position.x, top: position.y }}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setHoveringMenu(true)}
        onMouseLeave={() => setHoveringMenu(false)}
      >
        {embed.render()}

        {/* 文本块专属：标题 / 列表 / 待办 / 代码 / 引用 / 提示 */}
        <BlockTypeToolbar
          isTextualBlock={isTextualBlock}
          disabledActions={DISABLED_ACTIONS}
          isConvertActive={isConvertActive}
          onAction={handleMenuClick}
          t={t}
        />

        {/* 文本块专属：缩进对齐 / 字体 / 颜色 */}
        <TextFormatPanels
          isTextualBlock={isTextualBlock}
          showAutoIndent={isAutoIndentable(targetType)}
          isTextFormatable={isTextFormatable}
          currentAlign={currentAlign}
          currentIndent={currentIndent}
          autoIndentOn={autoIndentOn}
          indentOpen={indentOpen}
          fontOpen={fontOpen}
          colorOpen={colorOpen}
          setIndentOpen={setIndentOpen}
          setFontOpen={setFontOpen}
          setColorOpen={setColorOpen}
          setHoveringMenu={setHoveringMenu}
          onToggleAutoIndent={handleToggleAutoIndent}
          onAlign={handleAlign}
          onIndentChange={handleIndent}
          onFontChange={handleFontChange}
          onTextColorChange={handleTextColorChange}
          onBackgroundColorChange={handleBackgroundColorChange}
          t={t}
        />

        <div className={styles.divider} />
        {/* 交叉引用：把本块里的《文档标题》就地转成可点击的 @文档 */}
        {isTextualBlock && targetPath && hasConvertibleDocRefs(editor, targetPath) && (
          <button
            className={styles.btnAction}
            onClick={() => {
              const path = getTargetPath();
              closeAfterAction();
              if (path) convertDocRefsInBlock(editor, path);
            }}
          >
            <span className={styles.actionIcon}>@</span>
            <span>转为 @文档</span>
          </button>
        )}
        <button
          onClick={handleComment}
          className={styles.btnAction}
          disabled={DISABLED_ACTIONS.includes('comment')}
        >
          <span className={styles.actionIcon}>
            <CommentIcon size={16} />
          </span>
          <span>{t('blockMenu.comment')}</span>
        </button>
        <button
          onClick={() => handleMenuClick('cut')}
          className={styles.btnAction}
          disabled={DISABLED_ACTIONS.includes('cut')}
        >
          <span className={styles.actionIcon}>
            <ScissorsIcon size={16} />
          </span>
          <span>{t('blockMenu.cut')}</span>
        </button>
        <button
          onClick={() => handleMenuClick('copy')}
          className={styles.btnAction}
          disabled={DISABLED_ACTIONS.includes('copy')}
        >
          <span className={styles.actionIcon}>
            <CopyIcon size={16} />
          </span>
          <span>{t('blockMenu.copy')}</span>
        </button>
        <button
          onClick={() => handleMenuClick('delete')}
          className={styles.btnAction}
          disabled={DISABLED_ACTIONS.includes('delete')}
        >
          <span className={styles.actionIcon}>
            <TrashIcon size={16} />
          </span>
          <span>{t('blockMenu.delete')}</span>
        </button>
        <div className={styles.divider} />
        {/* 内嵌网页：文本块里插入嵌入块才有意义 */}
        {isTextualBlock && (
          <button
            className={styles.btnAction}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              const path = getTargetPath();
              if (!path) return;
              embed.start(getInsertPathAfter(path));
              forceCloseMenu();
            }}
          >
            <span className={styles.actionIcon}>
              <GlobeIcon size={16} />
            </span>
            <span>{t('blockPicker.embed')}</span>
          </button>
        )}
        {canInsertBelow && (
          <>
            <div className={styles.divider} />
            <Popover
              open={insertOpen}
              onOpenChange={(open) => {
                setInsertOpen(open);
                setHoveringMenu(open);
              }}
              // antd Popover 默认给内容容器 padding 12-16px，会让 BlockTypePicker
              // 内部看着比左侧 DocBar 块类型区宽一圈。归零让 picker 自身控制。
              overlayInnerStyle={{ padding: 0 }}
              content={
                <div
                  onMouseEnter={() => setHoveringMenu(true)}
                  onMouseLeave={() => setHoveringMenu(false)}
                >
                  <BlockTypePicker onSelect={handleInsertBlock} />
                </div>
              }
              trigger="click"
              placement="right"
            >
              <button
                className={`${styles.btnAction} ${insertOpen ? styles.btnActionActive : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setInsertOpen(!insertOpen);
                  setHoveringMenu(true);
                }}
              >
                <span className={styles.actionIcon}>
                  <PlusIcon size={16} />
                </span>
                <span>{t('blockMenu.insertBelow')}</span>
                <span className={styles.actionArrow}>{insertOpen ? '⌄' : '›'}</span>
              </button>
            </Popover>
          </>
        )}
      </div>
    </>
  );
};
