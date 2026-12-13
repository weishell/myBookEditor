import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Transforms } from 'slate';
import { ReactEditor, useSlateStatic, useSelected } from 'slate-react';
import { ElementWrapper } from '../element-wrapper/ElementWrapper';
import { BlockElementType } from '@/enums';
import { lockPageScroll } from '@/utils/scroll-lock';
import ResizeHandle from '../resize-handle/ResizeHandle';
import { useBlockAlign, BlockAlignButtons, alignToAlignSelf } from '../_shared/useBlockAlign';
import {
  useVisualBlockReadOnly,
  useBlockComment,
  BlockCommentButton,
} from '../_shared/useBlockComment';
import styles from './Timeline.module.less';
import {
  insertTimelineItemAt,
  normalizeTimelineAttrs,
  removeTimelineItem,
  updateTimelineItem,
  writeTimelineAttrs,
  type TimelineAttrs,
  type TimelineItem,
} from './timeline-node';

interface TimelineProps {
  attributes: any;
  children?: React.ReactNode;
  pluginId: string;
  element: { attrs: TimelineAttrs } & Record<string, any>;
}

// 四色轮换（对齐飞书：蓝 / 绿 / 紫 / 青）
const NODE_COLORS = [
  { card: styles.cardBlue, dot: styles.dotBlue },
  { card: styles.cardGreen, dot: styles.dotGreen },
  { card: styles.cardPurple, dot: styles.dotPurple },
  { card: styles.cardCyan, dot: styles.dotCyan },
] as const;

const DEFAULT_WIDTH = 900;
const DEFAULT_HEIGHT = 300;
/** 时间轴可视宽度小于该值时保留原生横向滚动，不再继续缩小内容 */
const MIN_AUTO_SCALE_WIDTH = 700;
/** 与 .canvasH 的左右内边距（16px 24px）保持一致 */
const CANVAS_PADDING_X = 24;

/**
 * 可编辑字段（非受控 contentEditable）
 *
 * 关键点：不能把 value 作为 children 渲染，否则每次输入触发重渲染后
 * React 会重写 DOM、光标跳回开头。这里改为「挂载时写入初始值 + 仅在
 * 外部值与 DOM 不一致时才回写」，自身输入引起的更新不会重置 DOM。
 */
interface EditableFieldProps {
  value: string;
  className: string;
  placeholder: string;
  onChange: (value: string) => void;
  /** 只读：仅展示文本，不允许就地编辑（阅读模式 / 只读数据源） */
  readOnly?: boolean;
}

const EditableField: React.FC<EditableFieldProps> = ({
  value,
  className,
  placeholder,
  onChange,
  readOnly,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 自身输入时 DOM 已是最新值，此处相等则跳过，避免重置光标
    if (el.textContent !== value) {
      el.textContent = value;
    }
  }, [value]);

  return (
    <div
      ref={ref}
      className={className}
      data-placeholder={placeholder}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      onInput={(e) => {
        if (readOnly) return;
        const el = e.currentTarget;
        if (!el.textContent) el.innerHTML = '';
        onChangeRef.current(el.textContent || '');
      }}
      onKeyDown={(e) => {
        // 阻止 Slate 接管块内按键（删除/回车不应删除整个时间轴块）
        e.stopPropagation();
      }}
    />
  );
};

/** 悬浮加号按钮（横向连接线段） */
const AddGapH: React.FC<{ onAdd: () => void; wide?: boolean; readOnly?: boolean }> = ({
  onAdd,
  wide,
  readOnly,
}) => {
  const { t } = useTranslation();
  const [hover, setHover] = useState(false);
  return (
    <div
      className={`${styles.gapH} ${wide ? styles.gapWideH : ''}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {hover && !readOnly && (
        <button
          className={styles.gapAddBtn}
          onClick={onAdd}
          title={wide ? t('timeline.addNode') : t('timeline.insertHere')}
          contentEditable={false}
          onMouseDown={(e) => e.preventDefault()}
        >
          +
        </button>
      )}
    </div>
  );
};

/** 悬浮加号按钮（纵向连接线段） */
const AddGapV: React.FC<{ onAdd: () => void; wide?: boolean; readOnly?: boolean }> = ({
  onAdd,
  wide,
  readOnly,
}) => {
  const { t } = useTranslation();
  const [hover, setHover] = useState(false);
  return (
    <div
      className={`${styles.gapV} ${wide ? styles.gapWideV : ''}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {hover && !readOnly && (
        <button
          className={styles.gapAddBtn}
          onClick={onAdd}
          title={wide ? t('timeline.addNode') : t('timeline.insertHere')}
          contentEditable={false}
          onMouseDown={(e) => e.preventDefault()}
        >
          +
        </button>
      )}
    </div>
  );
};

// ========== 图标 ==========

const SettingsIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const FullscreenIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
  </svg>
);

const ExitFullscreenIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
  </svg>
);

const TrashIcon = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </svg>
);

// ========== 主组件 ==========

const Timeline: React.FC<TimelineProps> = ({ attributes, children, pluginId, element }) => {
  const { t } = useTranslation();
  const editor = useSlateStatic();
  // normalizeNode 已兜底，这里再兜一层防止异常数据导致渲染崩溃
  const attrs: TimelineAttrs = normalizeTimelineAttrs(element.attrs);
  const isSelected = useSelected();

  // 只读：对齐 / 删除 / 加号 / 设置面板 / 就地编辑全部关掉，工具条只留「评论」
  const readOnly = useVisualBlockReadOnly();
  const comment = useBlockComment(element.id, t('blockPicker.timeline'));

  const [showToolbar, setShowToolbar] = useState(false);
  const [bounds, setBounds] = useState<DOMRect | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  // outer = 含边框的可视宽度（判断是否已达到可缩放宽度）；inner = 内容区宽度
  const [containerSize, setContainerSize] = useState({ outer: 0, inner: 0 });
  const [trackWidth, setTrackWidth] = useState(0);
  const hideTimerRef = useRef<number | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const attrsRef = useRef(attrs);
  attrsRef.current = attrs;
  const { align, setAlign } = useBlockAlign({ editor, element, attrsRef });

  const width = attrs.width || DEFAULT_WIDTH;
  const height = attrs.height || DEFAULT_HEIGHT;
  const items = attrs.items;
  const direction = attrs.direction;
  const sideMode = attrs.sideMode;

  // 横向内容比块宽时整体等比缩小到块内，避免出现横向滚动条；
  // 块本身窄于 700px 时不再缩放（缩得越小越难读），此时保留原生滚动。
  const innerScale =
    direction === 'horizontal' &&
    containerSize.outer >= MIN_AUTO_SCALE_WIDTH &&
    containerSize.inner > 0 &&
    trackWidth > 0
      ? Math.min(1, (containerSize.inner - CANVAS_PADDING_X * 2) / trackWidth)
      : 1;

  // 从「可滚动」切换到「缩放」时，把残留的横向滚动位置归零
  useEffect(() => {
    if (innerScale < 1 && containerRef.current) {
      containerRef.current.scrollLeft = 0;
    }
  }, [innerScale]);

  // Bounds 更新
  const updateBounds = useCallback(() => {
    if (containerRef.current) {
      setBounds(containerRef.current.getBoundingClientRect());
    }
  }, []);

  useEffect(() => {
    updateBounds();
    window.addEventListener('resize', updateBounds);
    window.addEventListener('scroll', updateBounds, true);
    return () => {
      window.removeEventListener('resize', updateBounds);
      window.removeEventListener('scroll', updateBounds, true);
    };
  }, [updateBounds]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      updateBounds();
      // clientWidth 不含边框/滚动条，正好是内容区宽度（用于计算缩放比例）
      setContainerSize({ outer: el.getBoundingClientRect().width, inner: el.clientWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateBounds]);

  // 横向轨道自然宽度：内容比块宽时缩放到块内显示，而不是出现横向滚动条。
  // transform 不影响布局尺寸，所以这里量到的始终是未缩放的原始宽度。
  useEffect(() => {
    const el = trackRef.current;
    if (!el) {
      setTrackWidth(0);
      return;
    }
    const measure = () => setTrackWidth(el.offsetWidth);
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [direction, items.length]);

  const getElementPath = useCallback(() => {
    try {
      return ReactEditor.findPath(editor, element as any);
    } catch {
      return null;
    }
  }, [editor, element]);

  const updateAttrs = useCallback(
    (patch: Partial<TimelineAttrs>) => {
      const path = getElementPath();
      if (!path) return;
      writeTimelineAttrs(editor, path, { ...attrsRef.current, ...patch } as TimelineAttrs);
    },
    [editor, getElementPath],
  );

  const handleResize = useCallback(
    (newWidth: number, newHeight: number) => {
      updateAttrs({ width: newWidth, height: newHeight });
    },
    [updateAttrs],
  );

  // 工具栏显隐
  const showToolbarHandler = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    // 悬浮展示延迟 300ms：避免鼠标划过块体时工具条闪现
    if (showTimerRef.current) return;
    showTimerRef.current = window.setTimeout(() => {
      showTimerRef.current = null;
      setShowToolbar(true);
    }, 300);
  }, []);

  const hideToolbarHandler = useCallback(() => {
    // 选中态常显；只读模式下没有选中概念，必须允许隐藏
    if (isSelected && !readOnly) return;
    // 取消尚未触发的展示计时，防止鼠标已离开工具条仍弹出
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setShowToolbar(false);
      hideTimerRef.current = null;
    }, 300);
  }, [isSelected, readOnly]);

  // 在指定位置插入节点（悬浮中间连接线 = 中间插入，末尾 = 追加）
  const handleInsertAt = useCallback(
    (index: number) => {
      const path = getElementPath();
      if (!path) return;
      insertTimelineItemAt(editor, path, attrsRef.current, index);
    },
    [editor, getElementPath],
  );

  const handleDeleteItem = useCallback(
    (itemId: string) => {
      const path = getElementPath();
      if (!path) return;
      removeTimelineItem(editor, path, attrsRef.current, itemId);
      if (selectedItemId === itemId) setSelectedItemId(null);
    },
    [editor, getElementPath, selectedItemId],
  );

  const handleItemChange = useCallback(
    (itemId: string, field: 'title' | 'detail' | 'time', value: string) => {
      const path = getElementPath();
      if (!path) return;
      updateTimelineItem(editor, path, attrsRef.current, itemId, field, value);
    },
    [editor, getElementPath],
  );

  const toggleDirection = useCallback(() => {
    updateAttrs({ direction: direction === 'horizontal' ? 'vertical' : 'horizontal' });
  }, [direction, updateAttrs]);

  const toggleSideMode = useCallback(() => {
    updateAttrs({ sideMode: sideMode === 'alternate' ? 'same' : 'alternate' });
  }, [sideMode, updateAttrs]);

  const handleRemove = useCallback(() => {
    const path = getElementPath();
    if (!path) return;
    Transforms.removeNodes(editor, { at: path });
  }, [editor, getElementPath]);

  // 点击外部关闭设置面板
  useEffect(() => {
    if (!showSettings) return;
    const handleClick = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [showSettings]);

  // 全屏：锁页面滚动 + ESC 退出（捕获阶段，先于编辑器快捷键）
  useEffect(() => {
    if (!fullscreen) return;
    const unlock = lockPageScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFullscreen(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      unlock();
      document.removeEventListener('keydown', onKey, true);
    };
  }, [fullscreen]);

  // ===== 卡片 / 时间标签 =====

  const renderCard = (item: TimelineItem, ci: number) => (
    <div
      className={`${styles.card} ${NODE_COLORS[ci].card} ${
        selectedItemId === item.id ? styles.cardSelected : ''
      }`}
      onClick={() => {
        if (readOnly) return;
        setSelectedItemId(item.id);
      }}
    >
      <EditableField
        className={styles.cardTitle}
        value={item.title}
        placeholder={t('timeline.titlePlaceholder')}
        onChange={(v) => handleItemChange(item.id, 'title', v)}
        readOnly={readOnly}
      />
      <EditableField
        className={styles.cardDetail}
        value={item.detail}
        placeholder={t('timeline.detailPlaceholder')}
        onChange={(v) => handleItemChange(item.id, 'detail', v)}
        readOnly={readOnly}
      />
      {!readOnly && (
        <button
          className={styles.deleteBtn}
          onClick={(e) => {
            e.stopPropagation();
            handleDeleteItem(item.id);
          }}
          title={t('timeline.deleteNode')}
          onMouseDown={(e) => e.preventDefault()}
        >
          <TrashIcon />
        </button>
      )}
    </div>
  );

  const renderTime = (item: TimelineItem) => (
    <EditableField
      className={styles.timeLabel}
      value={item.time}
      placeholder={t('timeline.timePlaceholder')}
      onChange={(v) => handleItemChange(item.id, 'time', v)}
      readOnly={readOnly}
    />
  );

  // ===== 横向节点：grid 三行，卡片与时间分居轴两侧 =====
  const renderNodeH = (item: TimelineItem, index: number) => {
    const ci = index % NODE_COLORS.length;
    // 卡片在上半区（同侧恒为上；交替按奇偶）
    const cardOnTop = sideMode === 'same' ? true : index % 2 === 0;
    return (
      <div className={styles.nodeH}>
        <div className={styles.halfTop}>{cardOnTop ? renderCard(item, ci) : renderTime(item)}</div>
        <div className={styles.dotRow}>
          <span className={`${styles.dot} ${NODE_COLORS[ci].dot}`} />
        </div>
        <div className={styles.halfBottom}>
          {cardOnTop ? renderTime(item) : renderCard(item, ci)}
        </div>
      </div>
    );
  };

  // ===== 纵向节点：grid 三列，卡片与时间分居轴两侧 =====
  const renderNodeV = (item: TimelineItem, index: number) => {
    const ci = index % NODE_COLORS.length;
    const cardOnLeft = sideMode === 'same' ? true : index % 2 === 0;
    return (
      <div className={styles.nodeV}>
        <div className={styles.colLeft}>{cardOnLeft ? renderCard(item, ci) : renderTime(item)}</div>
        <div className={styles.dotCol}>
          <span className={`${styles.dot} ${NODE_COLORS[ci].dot}`} />
        </div>
        <div className={styles.colRight}>
          {cardOnLeft ? renderTime(item) : renderCard(item, ci)}
        </div>
      </div>
    );
  };

  const renderHorizontal = (fit = false) => (
    <div className={styles.canvasH}>
      <div
        ref={fit ? trackRef : undefined}
        className={styles.trackH}
        style={
          fit && innerScale < 1
            ? { transform: `scale(${innerScale})`, transformOrigin: 'left center' }
            : undefined
        }
      >
        {items.map((item, index) => (
          <React.Fragment key={item.id}>
            {renderNodeH(item, index)}
            {/* 节点之间的连接线段：默认显示圆点虚线（动态：有节点就有、无节点就无），
                悬浮时变蓝色高亮 + 出现 + 按钮。中间段 = 中间插入；末尾宽段 = 追加 */}
            <AddGapH
              onAdd={() => handleInsertAt(index + 1)}
              wide={index === items.length - 1}
              readOnly={readOnly}
            />
          </React.Fragment>
        ))}
      </div>
    </div>
  );

  const renderVertical = () => (
    <div className={styles.canvasV}>
      <div className={styles.trackV}>
        {items.map((item, index) => (
          <React.Fragment key={item.id}>
            {renderNodeV(item, index)}
            <AddGapV
              onAdd={() => handleInsertAt(index + 1)}
              wide={index === items.length - 1}
              readOnly={readOnly}
            />
          </React.Fragment>
        ))}
      </div>
    </div>
  );

  return (
    <ElementWrapper type={BlockElementType.TIMELINE} pluginId={pluginId} attributes={attributes}>
      <div
        ref={wrapperRef}
        className={styles.wrapper}
        // 只读态正文纸面 pointer-events:none（见 core/index.tsx），这里恢复可交互
        style={readOnly ? { pointerEvents: 'auto' } : undefined}
        onMouseEnter={showToolbarHandler}
        onMouseLeave={hideToolbarHandler}
      >
        {/* 编辑器级悬浮工具栏 */}
        {showToolbar && (readOnly || !isSelected) && (
          <div
            className={styles.toolbar}
            onMouseEnter={showToolbarHandler}
            onMouseLeave={hideToolbarHandler}
          >
            {readOnly ? (
              <BlockCommentButton
                count={comment.count}
                onComment={comment.openComment}
                className={styles.toolbarButton}
              />
            ) : (
              <>
                <BlockAlignButtons
                  align={align}
                  onAlign={setAlign}
                  btnClass={styles.toolbarButton}
                  btnActiveClass={`${styles.toolbarButton} ${styles.toolbarButtonActive}`}
                  size={14}
                />
                <BlockCommentButton
                  count={comment.count}
                  onComment={comment.openComment}
                  className={styles.toolbarButton}
                  iconSize={14}
                />
                <button
                  onClick={handleRemove}
                  className={styles.toolbarButton}
                  title={t('timeline.delete')}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#666"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </button>
              </>
            )}
          </div>
        )}

        {/* 外层 frame = 定位容器；topRightBar 在这里 absolute，不受内部滚动影响。
            宽度不超过编辑器正文宽度：过宽时收窄到容器内，避免整页出现横向滚动条 */}
        <div
          className={styles.frame}
          data-visual-root
          style={{ width: `min(${width}px, 100%)`, height }}
        >
          {/* 右上角操作栏（不滚动）：只读时只留全屏，设置面板能改数据 */}
          <div className={styles.topRightBar}>
            <button
              className={styles.iconBtn}
              title={t('timeline.fullscreen')}
              onClick={() => setFullscreen(true)}
            >
              <FullscreenIcon />
            </button>
            {!readOnly && (
              <button
                className={styles.iconBtn}
                title={t('timeline.settings')}
                onClick={() => setShowSettings(!showSettings)}
              >
                <SettingsIcon />
              </button>
            )}
          </div>

          {/* 设置面板（不滚动） */}
          {!readOnly && showSettings && (
            <div ref={settingsRef} className={styles.settingsPanel}>
              <div className={styles.settingsItem} onClick={toggleSideMode}>
                <span className={styles.settingsLabel}>{t('timeline.alternate')}</span>
                {sideMode === 'alternate' && <span className={styles.checkIcon}>✓</span>}
              </div>
              <div className={styles.settingsItem} onClick={toggleSideMode}>
                <span className={styles.settingsLabel}>{t('timeline.sameSide')}</span>
                {sideMode === 'same' && <span className={styles.checkIcon}>✓</span>}
              </div>
              <div className={styles.settingsDivider} />
              <div className={styles.settingsItem} onClick={toggleDirection}>
                <span className={styles.settingsLabel}>{t('timeline.horizontal')}</span>
                {direction === 'horizontal' && <span className={styles.checkIcon}>✓</span>}
              </div>
              <div className={styles.settingsItem} onClick={toggleDirection}>
                <span className={styles.settingsLabel}>{t('timeline.vertical')}</span>
                {direction === 'vertical' && <span className={styles.checkIcon}>✓</span>}
              </div>
            </div>
          )}

          {/* 滚动容器：内容超出时出现滚动条 */}
          <div
            ref={containerRef}
            className={styles.container}
            contentEditable={false}
            suppressContentEditableWarning={true}
            style={{
              alignSelf: alignToAlignSelf(align),
              // 内容已等比缩放时，布局盒仍按原始宽度占用空间，隐藏溢出避免 fake 滚动条
              overflow: innerScale < 1 ? 'hidden' : undefined,
            }}
          >
            {/* 时间轴内容 */}
            {direction === 'horizontal' ? renderHorizontal(true) : renderVertical()}
          </div>
        </div>

        {/* 缩放手柄（只读下不出现） */}
        {!readOnly && (isSelected || showToolbar) && bounds && (
          <ResizeHandle
            bounds={bounds}
            onResize={handleResize}
            // ResizeHandle 内部按 newWidth / aspectRatio 推导高度，
            // 必须传真实比例（传 0 会得到 Infinity，导致高度被 normalize 打回默认值）
            aspectRatio={bounds.height > 0 ? bounds.width / bounds.height : 1}
            initialWidth={bounds.width}
            initialHeight={bounds.height}
          />
        )}
      </div>

      {/* 全屏覆盖层：portal 到 body，铺满视口；内容与内联版本同源（attrs 驱动，双端可编辑互同步） */}
      {fullscreen &&
        createPortal(
          <div className={styles.fullscreenOverlay}>
            <div className={styles.fullscreenFrame}>
              <div className={styles.topRightBar}>
                <button
                  className={styles.iconBtn}
                  title={t('timeline.exitFullscreen')}
                  onClick={() => setFullscreen(false)}
                >
                  <ExitFullscreenIcon />
                </button>
                {!readOnly && (
                  <button
                    className={styles.iconBtn}
                    title={t('timeline.settings')}
                    onClick={() => setShowSettings(!showSettings)}
                  >
                    <SettingsIcon />
                  </button>
                )}
              </div>
              {!readOnly && showSettings && (
                <div ref={settingsRef} className={styles.settingsPanel}>
                  <div className={styles.settingsItem} onClick={toggleSideMode}>
                    <span className={styles.settingsLabel}>{t('timeline.alternate')}</span>
                    {sideMode === 'alternate' && <span className={styles.checkIcon}>✓</span>}
                  </div>
                  <div className={styles.settingsItem} onClick={toggleSideMode}>
                    <span className={styles.settingsLabel}>{t('timeline.sameSide')}</span>
                    {sideMode === 'same' && <span className={styles.checkIcon}>✓</span>}
                  </div>
                  <div className={styles.settingsDivider} />
                  <div className={styles.settingsItem} onClick={toggleDirection}>
                    <span className={styles.settingsLabel}>{t('timeline.horizontal')}</span>
                    {direction === 'horizontal' && <span className={styles.checkIcon}>✓</span>}
                  </div>
                  <div className={styles.settingsItem} onClick={toggleDirection}>
                    <span className={styles.settingsLabel}>{t('timeline.vertical')}</span>
                    {direction === 'vertical' && <span className={styles.checkIcon}>✓</span>}
                  </div>
                </div>
              )}
              <div
                className={styles.container}
                contentEditable={false}
                suppressContentEditableWarning
              >
                {direction === 'horizontal' ? renderHorizontal() : renderVertical()}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {children}
    </ElementWrapper>
  );
};

export default Timeline;
