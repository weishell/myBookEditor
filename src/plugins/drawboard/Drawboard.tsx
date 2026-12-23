// 画板（drawui）块主组件 - 文档内渲染预览卡（含图形缩略图回显），点击/按键进入全屏编辑态
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactEditor, useSelected, useSlateStatic } from 'slate-react';
import { Transforms } from 'slate';
import { useTranslation } from 'react-i18next';
import { ElementWrapper } from '../element-wrapper/ElementWrapper';
import ResizeHandle from '../resize-handle/ResizeHandle';
import { BlockElementType } from '@/enums';
// 全屏画板编辑器（drawui-react 全量 + drawui 样式表）只有点开才需要，按需拉取；
// 文档里只显示缩略图时不该为它付首屏体积。
const DrawboardEditor = React.lazy(() => import('./DrawboardEditor'));
import DrawboardPreview from './DrawboardPreview';
import { type DrawboardAttrs } from './drawboard-utils';
import type { Shape } from 'drawui-core';
import { canWrite } from '@/data/store';
import { loadDrawboard, saveDrawboard } from '@/data/media';
import { useEditorMode } from '@/context/EditorContext';
import { useInlineComments } from '../inline-comment';
import { blockRangeKey } from '../inline-comment/store';
import { useBlockAlign, BlockAlignButtons, alignToAlignSelf } from '../_shared/useBlockAlign';
import styles from './Drawboard.module.less';

interface DrawboardProps {
  attributes: any;
  children?: React.ReactNode;
  pluginId: string;
  element: { id: string; attrs: DrawboardAttrs } & Record<string, any>;
}

const Drawboard: React.FC<DrawboardProps> = ({ attributes, children, pluginId, element }) => {
  const editor = useSlateStatic();
  const isSelected = useSelected();
  const { t } = useTranslation();
  const { attrs } = element;

  // 阅读模式：只保留「评论」一个操作（对齐/编辑/删除隐藏），进详情靠双击
  const { mode } = useEditorMode();
  const readMode = mode === 'read';
  const { threads, toggleBlockComment } = useInlineComments();

  const attrsRef = useRef(attrs);
  attrsRef.current = attrs;
  const { align, setAlign } = useBlockAlign({ editor, element, attrsRef });

  const [editing, setEditing] = useState(false);
  const [showToolbar, setShowToolbar] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const showTimerRef = useRef<number | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  // 缩放：拖动期间用本地尺寸预览，松开(mouseup)才写回 attrs
  const [dragSize, setDragSize] = useState<{ w: number; h: number } | null>(null);
  const draggingRef = useRef(false);
  const elementRef = useRef(element);
  elementRef.current = element;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const editingRef = useRef(false);
  editingRef.current = editing;

  const width = attrs?.width || 720;
  const height = attrs?.height || 400;
  const effW = dragSize?.w ?? width;
  const effH = dragSize?.h ?? height;

  // 当前画板的未解决评论数（块级评论会话以 block:<id> 为 rangeKey）
  const blockCommentCount = useMemo(
    () => threads.filter((t) => t.rangeKey === blockRangeKey(element.id) && !t.resolved).length,
    [threads, element.id],
  );

  // 图形数据：编辑中实时保存在 liveData（不写 Slate 历史，避免每次笔触都产生撤销记录）；
  // 关闭编辑器时一次性上传到 data/media/drawboards，文档节点只保留相对路径 attrs.src。
  //
  // ⚠️ 编辑期间只写 liveDataRef、不 setState（见 handleEditorDataChange）：
  //    这个组件是 Slate 元素，每帧 setState 会让整棵子树重渲染，
  //    并触发缩略图的全量重绘 + PNG 编码 —— 实测 40 个图形拖拽从 60fps 掉到 6fps。
  //    ref 不能像以前那样「每次渲染都从 state 同步」，否则编辑中的最新笔迹会被覆盖回旧值。
  const [liveData, setLiveData] = useState<Shape[] | undefined>(attrs?.data);
  const liveDataRef = useRef<Shape[] | undefined>(attrs?.data);
  /** 编辑期间是否有未提交的修改：切模式/卸载时据此决定要不要强制落盘 */
  const dirtyRef = useRef(false);

  // 旧文档可能只有 attrs.src（数据在独立文件里），进页面时按路径懒加载
  const [remoteShapes, setRemoteShapes] = useState<Shape[] | null>(null);
  useEffect(() => {
    if (attrs?.data?.length || !attrs?.src) return;
    let alive = true;
    loadDrawboard(attrs.src)
      .then((data) => {
        if (alive) {
          const shapes = data as Shape[];
          // 同步到 ref：未编辑就关闭时，提交的仍是文件里的原数据，而不是空数组
          liveDataRef.current = shapes;
          setRemoteShapes(shapes);
        }
      })
      .catch(() => {
        if (alive) setRemoteShapes([]);
      });
    return () => {
      alive = false;
    };
  }, [attrs?.data, attrs?.src]);

  // 编辑器内图形变化：编辑期间只记 ref（不触发重渲染），关闭时统一刷新缩略图
  const handleEditorDataChange = useCallback((shapes: Shape[]) => {
    liveDataRef.current = shapes;
    dirtyRef.current = true;
    if (editingRef.current) return;
    setLiveData(shapes);
  }, []);

  // 把图形提交到独立文件，并在节点上写相对路径（旧内联数据同时清掉）
  const commitShapes = useCallback(async (shapes?: Shape[]) => {
    const finalShapes = shapes ?? liveDataRef.current ?? [];
    const cur = elementRef.current as { attrs?: DrawboardAttrs };
    const baseAttrs: DrawboardAttrs = { ...(cur.attrs ?? {}) };
    dirtyRef.current = false;

    const writeAttrs = (next: DrawboardAttrs) => {
      try {
        const path = ReactEditor.findPath(editorRef.current, elementRef.current as any);
        if (path) {
          Transforms.setNodes(editorRef.current, { attrs: next } as any, { at: path });
        }
      } catch {
        /* ignore */
      }
    };

    if (!canWrite()) {
      writeAttrs({ ...baseAttrs, data: finalShapes });
      return;
    }

    // 先同步内联一份：保存文件是异步的，这期间组件可能被卸载（切页/切模式），
    // 卸载后异步的 setNodes 写不进文档，画板内容就会丢。先落内联数据兜底。
    writeAttrs({ ...baseAttrs, data: finalShapes });

    try {
      const src = await saveDrawboard(finalShapes, baseAttrs.src);
      const latest = (elementRef.current as { attrs?: DrawboardAttrs } | null)?.attrs ?? baseAttrs;
      const nextAttrs: DrawboardAttrs = { ...latest, src };
      delete nextAttrs.data;
      writeAttrs(nextAttrs);
    } catch {
      // 保存失败：保留内联数据，至少不丢内容
      const latest = (elementRef.current as { attrs?: DrawboardAttrs } | null)?.attrs ?? baseAttrs;
      writeAttrs({ ...latest, data: finalShapes });
    }
  }, []);

  const handleClose = useCallback(() => {
    setEditing(false);
    const finalShapes = liveDataRef.current;
    // 阅读态打开的是只读预览，本来没有改动；但若是编辑过程中被切到阅读，
    // 未提交的修改还在，必须照常落盘，不能因为 readMode 直接丢弃。
    if (readMode && !dirtyRef.current) return;
    void commitShapes(finalShapes);
    // 先把全屏层撤掉、这一帧画完，再生成缩略图：
    // 否则「全量重绘 + PNG 编码」会堵在关闭动作里，用户感觉退出卡一下。
    if (finalShapes) {
      window.setTimeout(() => setLiveData(finalShapes), 0);
    }
  }, [commitShapes, readMode]);

  const previewShapes = liveData ?? attrs?.data ?? remoteShapes ?? undefined;

  // 编辑中被切到阅读：先把这一轮修改落盘，再关掉全屏层；
  // 之后再双击进入的是只读权限的画板（permission="read"），不再是静态图片。
  useEffect(() => {
    if (!readMode || !editingRef.current) return;
    const finalShapes = liveDataRef.current;
    setEditing(false);
    if (finalShapes) {
      void commitShapes(finalShapes);
      window.setTimeout(() => setLiveData(finalShapes), 0);
    }
  }, [readMode, commitShapes]);

  // 切页/卸载时组件直接消失，不会走 handleClose：把编辑中的最新数据补交一次。
  useEffect(
    () => () => {
      if (editingRef.current && liveDataRef.current) {
        void commitShapes(liveDataRef.current);
      }
    },
    [commitShapes],
  );

  // 画板块被选中时，在窗口捕获阶段拦截 Enter → 进入全屏编辑。
  // 选捕获阶段在根节点 React/Slate 处理之前触发，preventDefault 会让 Slate 跳过插入换行等默认行为。
  useEffect(() => {
    if (!isSelected || readMode) return;
    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (editingRef.current) return;
      // 焦点在输入控件里时不抢 Enter（表格单元格换行、其它输入框提交等都要用默认行为）
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) {
        return;
      }
      if (e.key !== 'Enter' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      setEditing(true);
    };
    window.addEventListener('keydown', onKeyDownCapture, true);
    return () => window.removeEventListener('keydown', onKeyDownCapture, true);
  }, [isSelected, readMode]);

  const openEditor = useCallback(() => setEditing(true), []);

  // 点击卡片 → 把 Slate 选区落到当前画板块上（非文本块默认不随点击选中，
  // 需要手动 select 才能让「选中后按 Enter/方向键」的键盘链路生效）
  const handleSelect = useCallback(() => {
    // 阅读模式不做块选中（正文只读），双击才是进详情
    if (readMode) return;
    try {
      const path = ReactEditor.findPath(editor, element as any);
      Transforms.select(editor, path);
      ReactEditor.focus(editor);
    } catch {
      /* ignore */
    }
  }, [editor, element, readMode]);

  const handleRemove = useCallback(() => {
    try {
      const path = ReactEditor.findPath(editor, element as any);
      if (path) Transforms.removeNodes(editor, { at: path });
    } catch {
      /* ignore */
    }
  }, [editor, element]);

  // 评论按钮：以按钮位置弹出评论面板；同一画板重复点 = 追加到同一会话
  const handleComment = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      toggleBlockComment(element.id, t('drawboard.title'), rect.left, rect.bottom + 6);
    },
    [element.id, t, toggleBlockComment],
  );

  // 松开鼠标：把拖动得到的尺寸写回 attrs
  useEffect(() => {
    const onUp = () => {
      if (!draggingRef.current || !dragSize) return;
      draggingRef.current = false;
      const cur = elementRef.current;
      try {
        const path = ReactEditor.findPath(editorRef.current, cur as any);
        if (path) {
          const w = Math.min(Math.max(Math.round(dragSize.w), 320), 1200);
          const h = Math.min(Math.max(Math.round(dragSize.h), 240), 900);
          Transforms.setNodes(
            editorRef.current,
            { attrs: { ...cur.attrs, width: w, height: h } } as any,
            { at: path },
          );
        }
      } catch {
        /* ignore */
      }
      setDragSize(null);
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, [dragSize]);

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
    if (isSelected) return;
    // 取消尚未触发的展示计时，防止鼠标已离开工具条仍弹出
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setShowToolbar(false);
    }, 300);
  }, [isSelected]);

  const bounds = cardRef.current?.getBoundingClientRect();

  return (
    <ElementWrapper
      type={BlockElementType.DRAWBOARD}
      pluginId={pluginId}
      attributes={attributes}
      isEmpty={false}
    >
      <div
        className={styles.wrapper}
        onMouseEnter={showToolbarHandler}
        onMouseLeave={hideToolbarHandler}
      >
        {(showToolbar || (!readMode && isSelected)) && (
          <div
            className={styles.toolbar}
            onMouseEnter={showToolbarHandler}
            onMouseLeave={hideToolbarHandler}
          >
            {readMode ? (
              <button className={styles.toolbarButton} onClick={handleComment} title="添加评论">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                评论
                {blockCommentCount > 0 && (
                  <span className={styles.commentCount}>{blockCommentCount}</span>
                )}
              </button>
            ) : (
              <>
                <BlockAlignButtons
                  align={align}
                  onAlign={setAlign}
                  btnClass={styles.toolbarButton}
                  btnActiveClass={`${styles.toolbarButton} ${styles.toolbarButtonActive}`}
                />
                <div className={styles.toolbarDivider} />
                <button className={styles.toolbarButton} onClick={handleComment} title="添加评论">
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  评论
                  {blockCommentCount > 0 && (
                    <span className={styles.commentCount}>{blockCommentCount}</span>
                  )}
                </button>
                <button className={styles.toolbarButton} onClick={openEditor}>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M15 3h2a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4h2" />
                    <rect x="8" y="8" width="8" height="8" rx="1" />
                  </svg>
                  {t('drawboard.edit')}
                </button>
                <div className={styles.toolbarDivider} />
                <button className={styles.toolbarButton} onClick={handleRemove}>
                  <svg
                    width="14"
                    height="14"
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
                  {t('drawboard.delete')}
                </button>
              </>
            )}
          </div>
        )}

        <div
          ref={cardRef}
          data-visual-root
          className={styles.card}
          contentEditable={false}
          suppressContentEditableWarning={true}
          onClick={handleSelect}
          onDoubleClick={openEditor}
          title={readMode ? t('drawboard.doubleClickView') : t('drawboard.doubleClickTitle')}
          style={{
            alignSelf: alignToAlignSelf(align),
            maxWidth: `min(${effW}px, 100%)`,
            aspectRatio: `${effW} / ${effH}`,
          }}
        >
          <div className={styles.titleBar}>
            <span className={styles.titleIcon}>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="8" y="14" width="9" height="7" rx="1" />
              </svg>
            </span>
            <span>{t('drawboard.title')}</span>
          </div>
          <div className={styles.previewArea}>
            {previewShapes && previewShapes.length > 0 ? (
              <DrawboardPreview shapes={previewShapes} />
            ) : (
              <>
                <div className={styles.emptyIcon}>
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="3" width="7" height="7" rx="1" />
                    <rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="8" y="14" width="9" height="7" rx="1" />
                    <line x1="6.5" y1="10" x2="6.5" y2="14" />
                    <line x1="17.5" y1="10" x2="17.5" y2="14" />
                    <line x1="6.5" y1="14" x2="11.5" y2="14" />
                    <line x1="17.5" y1="14" x2="11.5" y2="14" />
                  </svg>
                </div>
                <span className={styles.emptyText}>
                  {readMode ? t('drawboard.doubleClickView') : t('drawboard.clickToEdit')}
                </span>
                {!readMode && <span className={styles.hint}>{t('drawboard.hint')}</span>}
              </>
            )}
          </div>
        </div>

        {/* 选中时显示缩放手柄（放在 .wrapper 内，避免被 .card 的 overflow:hidden 裁掉） */}
        {!readMode && isSelected && bounds && (
          <ResizeHandle
            bounds={bounds}
            aspectRatio={effW / effH}
            initialWidth={effW}
            initialHeight={effH}
            onResize={(w, h) => {
              draggingRef.current = true;
              setDragSize({ w, h });
            }}
          />
        )}
      </div>

      {/* Slate children - 必须渲染 */}
      {children}

      {editing && (
        <React.Suspense fallback={null}>
          <DrawboardEditor
            // 与卡片缩略图统一取数顺序：liveData 优先，避免 attrs.data 旧快照覆盖最新编辑
            initialData={previewShapes}
            onDataChange={handleEditorDataChange}
            onClose={handleClose}
            readOnly={readMode}
          />
        </React.Suspense>
      )}
    </ElementWrapper>
  );
};

export default Drawboard;
