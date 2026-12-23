import { useState, useEffect, useCallback, useRef } from 'react';
import { useSlate } from 'slate-react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from 'antd';
import { Element } from 'slate';
import { useInlineComments } from '@/plugins/inline-comment';
import { headingBlockLabel } from '@/utils/block-label';
import {
  CodeBlockIcon,
  CommentIcon,
  InlineCodeIcon,
  LinkIcon,
  QuoteIcon,
  SigmaIcon,
  SparklesIcon,
  TableIcon,
} from '@/components/icons/lineIcons';
import {
  toggleMark,
  toggleBlock,
  MarkTypes,
  isMarkActive,
  isSelectionExpanded,
  setColor,
  setBackgroundColor,
  setFontFamily,
} from '@/plugins';
import { BlockElementType, Z_INDEX_HIGHEST } from '@/enums';
import ColorPicker from '@/components/ColorPicker';
import AlignIndentPanel, { AlignIcon } from '@/components/AlignIndentPanel';
import {
  setBlockAlignment,
  getBlockAlign,
  getSelectionAlignBlocks,
  type TextAlignValue,
} from '@/utils/alignment';
import { getIndent, getSelectionIndentBlocks } from '@/utils/indent';
import { indentSelection } from '@/plugins/lilist';
import FontPicker from '@/components/FontPicker';
import { ArtTextMenu } from '@/plugins/art-text';
import { insertTable } from '@/plugins/table/table-operations';
import { insertFormula, FormulaEditor } from '@/plugins';
import { insertHyperlink, HyperlinkEditor } from '@/plugins';
import styles from './FloatBar.module.less';
import { computeFloatBarPosition, TOOLBAR_WIDTH } from './layout';
import type { BlockType } from './blockType';
import { getActiveBlockType, resolveBlockTypeKey } from './blockType';
import { blockTypeIcon, blockTypeIconComponent } from './blockTypeIcons';

/**
 * 判断当前选区是否位于 HEADING_TITLE 独立标题块中
 * —— 独立标题中需要屏蔽全部 FloatBar 功能
 */
const isSelectionInHeadingTitle = (editor: any): boolean => {
  const { selection } = editor;
  if (!selection) return false;
  try {
    const [match] = Array.from(
      editor.nodes({
        at: selection,
        mode: 'lowest',
        match: (n: unknown) =>
          !editor.isEditor(n) &&
          Element.isElement(n) &&
          (n as any).type === BlockElementType.HEADING_TITLE,
      }),
    );
    return !!match;
  } catch {
    return false;
  }
};

// 重新导出，方便外部组件直接 import 此文件复用
export type { BlockType };
export { getActiveBlockType, resolveBlockTypeKey };

/** FloatBar 上会显示激活态的字符格式按钮（顺序即工具栏顺序） */
const MARK_BUTTON_KEYS = [
  MarkTypes.BOLD,
  MarkTypes.ITALIC,
  MarkTypes.UNDERLINE,
  MarkTypes.STRIKETHROUGH,
  MarkTypes.CODE,
] as const;

/** 一次性读出当前选区的全部字符格式激活态 */
const readActiveMarks = (editor: any): Record<string, boolean> => {
  const next: Record<string, boolean> = {};
  for (const key of MARK_BUTTON_KEYS) next[key] = isMarkActive(editor, key);
  return next;
};

/** 合并菜单项 → toggleBlock 参数的映射 */ const CONVERT_TARGETS: Record<
  BlockType,
  { format: BlockElementType; level?: number }
> = {
  paragraph: { format: BlockElementType.PARAGRAPH },
  h1: { format: BlockElementType.HEADING, level: 1 },
  h2: { format: BlockElementType.HEADING, level: 2 },
  h3: { format: BlockElementType.HEADING, level: 3 },
  h4: { format: BlockElementType.HEADING, level: 4 },
  h5: { format: BlockElementType.HEADING, level: 5 },
  h6: { format: BlockElementType.HEADING, level: 6 },
  h7: { format: BlockElementType.HEADING, level: 7 },
  h8: { format: BlockElementType.HEADING, level: 8 },
  h9: { format: BlockElementType.HEADING, level: 9 },
  numbered: { format: BlockElementType.NUMBERED_LIST },
  bulleted: { format: BlockElementType.BULLETED_LIST },
  todo: { format: BlockElementType.TODO_LIST },
  quote: { format: BlockElementType.BLOCKQUOTE },
  hint: { format: BlockElementType.HINT_BLOCK },
  'code-block': { format: BlockElementType.CODE_BLOCK },
};

/**
 * 合并后的"块类型"下拉菜单（飞书同款：一行一项，主色高亮当前类型 + ✓ 对勾，
 * "其他标题"为右侧 hover 弹出的二级子菜单）。
 *
 * 内部用 React state 控制子菜单展开，避免 CSS :hover 跨越子菜单边界时掉层。
 */
interface BlockTypeDropdownProps {
  activeBlockKey: BlockType | null;
  onConvert: (key: BlockType) => void;
}

interface BlockTypeItemProps {
  Icon: React.ComponentType<{ color?: string; size?: number }>;
  label: string;
  active: boolean;
  onSelect: () => void;
}

/**
 * 块类型下拉里的一行。
 * 和 ToolButton 同理，必须放在模块作用域：定义在 BlockTypeDropdown 内部的话，
 * 下拉每次重渲染都会产生新的组件类型，整列按钮（含二级子菜单）被卸载重建。
 */
function BlockTypeItem({ Icon, label, active, onSelect }: BlockTypeItemProps) {
  return (
    <button
      className={`${styles.menuItem} ${active ? styles.menuItemActive : ''}`}
      // 按下不抢焦点：否则 contenteditable 失焦 → 浏览器折叠 DOM 选区，
      // 后续所有格式操作都拿不到原来的选中范围
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      <span className={styles.menuItemIcon}>
        <Icon size={16} />
      </span>
      <span className={styles.menuItemLabel}>{label}</span>
      {active && <span className={styles.menuItemCheck}>✓</span>}
    </button>
  );
}

const BlockTypeDropdown = ({ activeBlockKey, onConvert }: BlockTypeDropdownProps) => {
  const { t } = useTranslation();
  const [submenu, setSubmenu] = useState<'more' | null>(null);

  const closeSubmenu = () => setSubmenu(null);
  const openSubmenu = () => setSubmenu('more');

  // 15 行共用同一组 props 推导，避免每行重复写 active 判断和回调
  const itemProps = (target: BlockType) => ({
    active: activeBlockKey === target,
    onSelect: () => onConvert(target),
  });

  // "其他标题"父项本身不可点（不能等同于某个具体级别），只承载子菜单
  const moreActive =
    activeBlockKey === 'h4' ||
    activeBlockKey === 'h5' ||
    activeBlockKey === 'h6' ||
    activeBlockKey === 'h7' ||
    activeBlockKey === 'h8' ||
    activeBlockKey === 'h9';

  return (
    <div className={`${styles.dropdown} ${styles.dropdownBlock}`}>
      <BlockTypeItem
        Icon={blockTypeIconComponent('paragraph')!}
        label={t('blockPicker.paragraph')}
        {...itemProps('paragraph')}
      />
      <BlockTypeItem
        Icon={blockTypeIconComponent('h1')!}
        label={headingBlockLabel(t, 1)}
        {...itemProps('h1')}
      />
      <BlockTypeItem
        Icon={blockTypeIconComponent('h2')!}
        label={headingBlockLabel(t, 2)}
        {...itemProps('h2')}
      />
      <BlockTypeItem
        Icon={blockTypeIconComponent('h3')!}
        label={headingBlockLabel(t, 3)}
        {...itemProps('h3')}
      />

      <div
        className={`${styles.menuItemWithSub} ${submenu === 'more' ? styles.open : ''}`}
        onMouseEnter={openSubmenu}
        onMouseLeave={closeSubmenu}
      >
        <div className={`${styles.menuItem} ${moreActive ? styles.menuItemActive : ''}`}>
          <span className={styles.menuItemIcon}>
            {/* "Hn" 用文字版（无需独立 SVG），跟其它图标 16px 占位对齐 */}
            <span style={{ fontSize: 11, fontWeight: 'bold', color: 'currentColor' }}>Hn</span>
          </span>
          <span className={styles.menuItemLabel}>{t('blockPicker.moreHeadings')}</span>
          {moreActive && <span className={styles.menuItemCheck}>✓</span>}
          <span className={styles.submenuArrow}>›</span>
        </div>
        {submenu === 'more' && (
          <div className={styles.submenu}>
            <BlockTypeItem
              Icon={blockTypeIconComponent('h4')!}
              label={headingBlockLabel(t, 4)}
              {...itemProps('h4')}
            />
            <BlockTypeItem
              Icon={blockTypeIconComponent('h5')!}
              label={headingBlockLabel(t, 5)}
              {...itemProps('h5')}
            />
            <BlockTypeItem
              Icon={blockTypeIconComponent('h6')!}
              label={headingBlockLabel(t, 6)}
              {...itemProps('h6')}
            />
            <BlockTypeItem
              Icon={blockTypeIconComponent('h7')!}
              label={headingBlockLabel(t, 7)}
              {...itemProps('h7')}
            />
            <BlockTypeItem
              Icon={blockTypeIconComponent('h8')!}
              label={headingBlockLabel(t, 8)}
              {...itemProps('h8')}
            />
            <BlockTypeItem
              Icon={blockTypeIconComponent('h9')!}
              label={headingBlockLabel(t, 9)}
              {...itemProps('h9')}
            />
          </div>
        )}
      </div>

      <div className={styles.dividerHorizontal} />
      <BlockTypeItem
        Icon={blockTypeIconComponent('numbered')!}
        label={t('blockPicker.numberedList')}
        {...itemProps('numbered')}
      />
      <BlockTypeItem
        Icon={blockTypeIconComponent('bulleted')!}
        label={t('blockPicker.bulletedList')}
        {...itemProps('bulleted')}
      />
      <BlockTypeItem
        Icon={blockTypeIconComponent('todo')!}
        label={t('blockMenu.todoTitle')}
        {...itemProps('todo')}
      />

      <div className={styles.dividerHorizontal} />
      <BlockTypeItem
        Icon={blockTypeIconComponent('code-block')!}
        label={t('blockPicker.codeBlock')}
        {...itemProps('code-block')}
      />
      <BlockTypeItem
        Icon={blockTypeIconComponent('quote')!}
        label={t('blockMenu.quoteTitle')}
        {...itemProps('quote')}
      />
      <BlockTypeItem
        Icon={blockTypeIconComponent('hint')!}
        label={t('blockPicker.hintBlock')}
        {...itemProps('hint')}
      />
    </div>
  );
};

/**
 * 字符格式激活态的浅比较。
 * 拖动选区时 selectionchange 会连续触发，若每次都用新对象 setState，
 * FloatBar 会整棵重渲染（16 个按钮 + Tooltip 全部重建）。这里用于判断"真的变了吗"。
 */
function marksEqual(prev: Record<string, boolean>, next: Record<string, boolean>): boolean {
  const prevKeys = Object.keys(prev);
  if (prevKeys.length !== Object.keys(next).length) return false;
  return prevKeys.every((key) => prev[key] === next[key]);
}

interface ToolButtonProps {
  icon: React.ReactNode;
  label?: string;
  onClick: () => void;
  hasDropdown?: boolean;
  className?: string;
  disabled?: boolean;
  active?: boolean;
  /** 悬浮提示文案（未传则不挂 Tooltip） */
  tip?: string;
}

/**
 * 工具条按钮。
 * 必须定义在模块作用域：放在 FloatBar 内部的话，每次重渲染都会产生新的组件类型，
 * React 会把整排按钮的 DOM 卸载再重建（Tooltip 也随之重挂）。
 */
function ToolButton({
  icon,
  label,
  onClick,
  hasDropdown,
  className,
  disabled,
  active,
  tip,
}: ToolButtonProps) {
  const button = (
    <button
      // 关键：按下时不让按钮拿走焦点。
      // 否则 contenteditable 失焦 → Chrome 折叠 DOM 选区（有概率变成整段/整块选中），
      // 我们随后读到的是"错的"选区，格式操作位置就漂了。
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onClick();
      }}
      className={`${styles.toolButton} ${className || ''} ${disabled ? styles.disabled : ''} ${
        active ? styles.toolButtonActive : ''
      }`}
      disabled={disabled}
      // 图标按钮没有可读文本，读屏软件只能靠这里命名；与悬浮提示同文案
      aria-label={tip}
    >
      {icon}
      {label && <span className={styles.toolButtonLabel}>{label}</span>}
      {hasDropdown && <span className={styles.dropdownArrow}>▼</span>}
    </button>
  );

  if (!tip) return button;

  // 工具条 z-index 是 10000，默认 1070 的 Tooltip 会被压到浮层下面，
  // 所以和其他浮层内的 Tooltip 一样取最高档位。
  return (
    <Tooltip title={tip} placement="top" mouseLeaveDelay={0} zIndex={Z_INDEX_HIGHEST}>
      {button}
    </Tooltip>
  );
}

export default function FloatBar() {
  const editor = useSlate();
  const { t } = useTranslation();
  const { createFromSelection } = useInlineComments();
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  // 当前选区所在的块类型 key（用于合并菜单中主题色高亮 + ✓ 标记）。
  // 用本地 state 而不是 useSlate 派生：BookEditor 把 onChange 改成了 no-op，
  // 单靠 Slate 自身 context 不会触发重渲染。这里在 mouseup/selectionchange 里
  // 主动刷新，配合 onClick 触发块切换后的下一次 mouseup 自然同步。
  const [activeBlockKey, setActiveBlockKey] = useState<BlockType | null>(null);
  // 当前选区的字符格式激活态（B / I / U / 行内代码）。
  // 同样因为 BookEditor 的 onChange 是 no-op，Slate context 不会驱动重渲染，
  // 只能在 mouseup / selectionchange / 点完按钮后主动读一次。
  const [activeMarks, setActiveMarks] = useState<Record<string, boolean>>({});
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const calculatePosition = useCallback(() => {
    const selection = window.getSelection();
    // 文档纸张容器约束（<div data-paper> 在 core/index.tsx 里）；
    // 浮栏必须落在文档区域内，不跑到侧边栏/壁纸上去。
    // 每次重算都重新 querySelector，确保 DOM 变化（比如纸张宽度自适应窗口）时
    // 约束也始终是最新值。开销可忽略（RAF 节流 + 极少触发）。
    let containerClamp: { left: number; right: number } | undefined;
    if (typeof document !== 'undefined') {
      const paper = document.querySelector<HTMLElement>('[data-paper]');
      if (paper) {
        const r = paper.getBoundingClientRect();
        // 容器不可见或宽 < 浮栏宽度时跳过容器约束，退回单纯视口钳制
        if (r.width > TOOLBAR_WIDTH) {
          containerClamp = { left: r.left, right: r.right };
        }
      }
    }
    const next = computeFloatBarPosition(
      selection,
      { w: window.innerWidth, h: window.innerHeight },
      containerClamp,
    );
    if (!next) {
      setVisible(false);
      return;
    }
    setPosition(next);
    setVisible(true);
  }, []);

  const refreshActive = useCallback(() => {
    const nextBlockKey = getActiveBlockType(editor);
    const nextMarks = readActiveMarks(editor);
    // 用函数式更新 + 等值短路：拖动选区时 selectionchange 会连续触发，
    // 状态没变就返回原引用，React 直接跳过这次渲染。
    setActiveBlockKey((prev) => (prev === nextBlockKey ? prev : nextBlockKey));
    setActiveMarks((prev) => (marksEqual(prev, nextMarks) ? prev : nextMarks));
  }, [editor]);

  useEffect(() => {
    const handleMouseUp = () => {
      // 公式/超链接编辑器打开时：不因选区变化收起 FloatBar（否则会连带卸载弹层）
      if (formulaOpen || linkOpen) return;
      // 等下一帧再算位置：确保选区/DOM 已稳定；同帧多次触发自动合并，不用拍脑袋的毫秒数
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        calculatePosition();
        refreshActive();
      });
    };

    const handleSelectionChange = () => {
      // 公式/超链接编辑器打开时：保持 FloatBar 可见（避免点击输入框导致选区丢失而隐藏）
      if (formulaOpen || linkOpen) return;
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        setVisible(false);
        return;
      }
      refreshActive();
    };

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // 公式/超链接编辑器弹层也算浮层区域，点击不关闭 FloatBar
      if (
        !target.closest('.float-bar') &&
        !target.closest('[data-formula-editor]') &&
        !target.closest('[data-hyperlink-editor]')
      ) {
        setVisible(false);
        setActiveMenu(null);
        setFormulaOpen(false);
        setLinkOpen(false);
      }
    };

    let scrollRafId: number | null = null;
    const handleScroll = () => {
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        if (visible) {
          calculatePosition();
        }
      });
    };

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('click', handleClick);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);

    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('click', handleClick);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId);
      }
    };
    // refreshActive 也要进 deps：它是 useCallback([editor])，editor 引用稳定，
    // 所以不会导致监听器反复重挂；但 lint 规则要求闭包里用到的值都列出来。
  }, [calculatePosition, refreshActive, visible, formulaOpen, linkOpen]);

  // 选区在 HEADING_TITLE 独立标题中：完全不显示 FloatBar（禁用所有格式化能力）
  // 公式/超链接弹层打开时始终渲染，避免 FloatBar 提前 return null 导致弹层被卸载消失
  if ((!visible || isSelectionInHeadingTitle(editor)) && !formulaOpen && !linkOpen) return null;

  const handleFormatClick = (format: string, isMark: boolean, level?: number) => {
    if (isMark) {
      // 字符格式必须有实际选中范围：折叠光标点 B 只是改「后续输入格式」，
      // 用户看不到任何反馈，干脆不处理
      if (isSelectionExpanded(editor)) {
        toggleMark(editor, format);
        // 点完立刻回读：加粗/取消后图标高亮必须马上跟上（不等下一次选区变化）
        setActiveMarks(readActiveMarks(editor));
      }
    } else {
      toggleBlock(editor, format as BlockElementType, level ? { level } : undefined);
      setActiveBlockKey(getActiveBlockType(editor));
    }
    setActiveMenu(null);
  };

  // —— 缩进 / 对齐：作用于"当前选区的顶层块"，多行选区同样支持 ——
  // ⚠️ 取块不能用 Editor.above：跨多块选区时它返回 undefined，会让面板被误判成
  // "不可用"而整片变灰 —— 这正是"多选不能控制"的原因。这里与真正执行改动的取块逻辑同源。
  const indentBlocks = getSelectionIndentBlocks(editor);
  const alignBlocks = getSelectionAlignBlocks(editor);
  // 可缩进的块一定也可对齐（INDENTABLE ⊆ ALIGNABLE），优先用缩进结果
  const formatBlocks = (indentBlocks ?? alignBlocks) as { node: any; path: number[] }[] | null;
  const isAlignFormatable = !!formatBlocks?.length;
  const currentAlign = getBlockAlign(formatBlocks?.[0]?.node);
  const indentLevels = (formatBlocks ?? []).map((b) => getIndent(b.node));
  const currentIndent = indentLevels.length ? Math.min(...indentLevels) : 0;
  const currentIndentMax = indentLevels.length ? Math.max(...indentLevels) : 0;

  const handleAlign = (align: TextAlignValue) => {
    // 不传 path：setBlockAlignment 内部取选区顶层块
    setBlockAlignment(editor, align);
  };
  const handleIndentChange = (delta: number) => {
    // indentSelection：选区缩进（±1）。列表项会连带其更深的子项整支平移，并重排序号。
    indentSelection(editor, delta > 0 ? 1 : -1);
  };

  return (
    <div className="float-bar">
      <div
        ref={toolbarRef}
        className={styles.toolbar}
        style={{
          left: position.x,
          top: position.y,
        }}
      >
        <div className={styles.wrapper}>
          <ToolButton
            // 主工具栏的"块类型"按钮：跟随当前选区所在块动态变化（H5 → H5 图、
            // 有序列表 → OlListIcon，等等），无选区时 fallback 到 'T' 文本。
            icon={blockTypeIcon(activeBlockKey) ?? 'T'}
            tip={t('floatBar.blockType')}
            onClick={() => setActiveMenu(activeMenu === 'block' ? null : 'block')}
            hasDropdown
          />
          {activeMenu === 'block' && (
            <BlockTypeDropdown
              activeBlockKey={activeBlockKey}
              onConvert={(key) => {
                const m = CONVERT_TARGETS[key];
                toggleBlock(editor, m.format, m.level ? { level: m.level } : undefined);
                // 主动同步高亮：core 把 onChange 改成了 no-op，不依赖 Slate 自身通知
                setActiveBlockKey(getActiveBlockType(editor));
                setActiveMenu(null);
              }}
            />
          )}
        </div>
        <div className={styles.wrapper}>
          <ToolButton
            // 图标跟随当前对齐方式（左/中/右），一眼能看出当前状态
            icon={<AlignIcon align={currentAlign ?? 'left'} size={18} />}
            tip={t('floatBar.align')}
            onClick={() => setActiveMenu(activeMenu === 'align' ? null : 'align')}
            hasDropdown
          />
          {activeMenu === 'align' && (
            <div className={styles.dropdown}>
              <AlignIndentPanel
                disabled={!isAlignFormatable}
                align={currentAlign}
                indent={currentIndent}
                indentMin={currentIndent}
                indentMax={currentIndentMax}
                onAlign={handleAlign}
                onIndentChange={handleIndentChange}
              />
            </div>
          )}
        </div>
        <div className={styles.divider} />
        <ToolButton
          icon={<span className={styles.iconBold}>B</span>}
          tip={t('floatBar.bold')}
          active={!!activeMarks[MarkTypes.BOLD]}
          onClick={() => handleFormatClick(MarkTypes.BOLD, true)}
        />
        <ToolButton
          icon={<span className={styles.iconItalic}>I</span>}
          tip={t('floatBar.italic')}
          active={!!activeMarks[MarkTypes.ITALIC]}
          onClick={() => handleFormatClick(MarkTypes.ITALIC, true)}
        />
        <ToolButton
          icon={<span className={styles.iconUnderline}>U</span>}
          tip={t('floatBar.underline')}
          active={!!activeMarks[MarkTypes.UNDERLINE]}
          onClick={() => handleFormatClick(MarkTypes.UNDERLINE, true)}
        />
        <ToolButton
          // 删除线：字母 S 本身带一条横线，与 B/I/U 的字符按钮保持同一套视觉
          icon={<span className={styles.iconStrike}>S</span>}
          tip={t('floatBar.strikethrough')}
          active={!!activeMarks[MarkTypes.STRIKETHROUGH]}
          onClick={() => handleFormatClick(MarkTypes.STRIKETHROUGH, true)}
        />
        <div className={styles.divider} />
        <ColorPicker
          onTextColorChange={(color) => {
            if (isSelectionExpanded(editor)) setColor(editor, color);
          }}
          onBackgroundColorChange={(color) => {
            if (isSelectionExpanded(editor)) setBackgroundColor(editor, color);
          }}
        />
        <div className={styles.divider} />
        <div className={styles.wrapper}>
          <ToolButton
            icon="Aa"
            label=""
            tip={t('floatBar.font')}
            onClick={() => setActiveMenu(activeMenu === 'font' ? null : 'font')}
            hasDropdown
          />
          {activeMenu === 'font' && (
            <div className={`${styles.dropdown} ${styles.dropdownFont}`}>
              <FontPicker
                onFontChange={(family) => {
                  if (isSelectionExpanded(editor)) setFontFamily(editor, family || null);
                  setActiveMenu(null);
                }}
              />
            </div>
          )}
        </div>
        <div className={styles.divider} />
        <div className={styles.wrapper}>
          <ToolButton
            icon={<SparklesIcon size={16} />}
            tip={t('floatBar.artText')}
            onClick={() => setActiveMenu(activeMenu === 'art' ? null : 'art')}
            hasDropdown
          />
          <ArtTextMenu
            editor={editor}
            visible={activeMenu === 'art'}
            position={{ x: position.x + 180, y: position.y + 36 }}
            onClose={() => setActiveMenu(null)}
          />
        </div>
        <div className={styles.divider} />
        <ToolButton
          icon={<InlineCodeIcon size={16} />}
          tip={t('floatBar.inlineCode')}
          active={!!activeMarks[MarkTypes.CODE]}
          onClick={() => handleFormatClick(MarkTypes.CODE, true)}
        />
        <ToolButton
          icon={<QuoteIcon size={16} />}
          tip={t('floatBar.quote')}
          onClick={() => handleFormatClick(BlockElementType.BLOCKQUOTE, false)}
        />
        <ToolButton
          icon={<CodeBlockIcon size={16} />}
          tip={t('floatBar.codeBlock')}
          onClick={() => handleFormatClick(BlockElementType.CODE_BLOCK, false)}
        />
        <ToolButton
          icon={<SigmaIcon size={16} />}
          tip={t('floatBar.formula')}
          onClick={() => {
            setActiveMenu(null);
            setFormulaOpen(true);
          }}
        />
        <div className={styles.divider} />
        <ToolButton
          icon={<TableIcon size={16} />}
          tip={t('floatBar.table')}
          onClick={() => {
            insertTable(editor, 3, 3);
            setVisible(false);
          }}
        />
        <ToolButton
          icon={<LinkIcon size={16} />}
          tip={t('floatBar.link')}
          onClick={() => {
            setActiveMenu(null);
            setLinkOpen(true);
          }}
        />
        <ToolButton
          icon={<CommentIcon size={16} />}
          tip={t('floatBar.comment')}
          onClick={() => {
            const ok = createFromSelection();
            if (ok) setVisible(false);
          }}
        />
      </div>
      {formulaOpen && (
        <FormulaEditor
          initialValue=""
          anchorRef={toolbarRef}
          onCommit={(value) => {
            insertFormula(editor, value);
            setFormulaOpen(false);
            setVisible(false);
          }}
          onCancel={() => setFormulaOpen(false)}
        />
      )}
      {linkOpen && (
        <HyperlinkEditor
          initialText={window.getSelection()?.toString().trim() ?? ''}
          initialUrl=""
          anchorRef={toolbarRef}
          onCommit={(text, url) => {
            insertHyperlink(editor, { text, url });
            setLinkOpen(false);
            setVisible(false);
          }}
          onCancel={() => {
            setLinkOpen(false);
            setVisible(false);
          }}
        />
      )}
    </div>
  );
}
