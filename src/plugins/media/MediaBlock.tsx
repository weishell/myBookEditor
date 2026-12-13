// 文件 / 视频 媒体块插件 - 主组件
// 三套展示层（layer）：
//  - text：行内紧凑文本层（图标 + 文件名，最小占用）
//  - card：卡片层（图标 + 文件名 + 大小 + 操作）
//  - view：视图层（行内展开：文本文件显示正文，视频显示播放器）
// eye 图标始终可打开更大尺寸的预览浮层（Modal）。

import React, { useState, useCallback, useRef, useEffect, useSyncExternalStore } from 'react';
import { Transforms } from 'slate';
import { ReactEditor, useSlateStatic, useSelected, useReadOnly } from 'slate-react';
import { useTranslation } from 'react-i18next';
import { ElementWrapper } from '../element-wrapper/ElementWrapper';
import { BlockElementType } from '@/enums';
import { copyBlockToClipboard } from '@/utils/clipboard';
import { uploadProgressStore } from '@/plugins/image/uploadImage';
import { AlignIcon } from '@/components/AlignIndentPanel';
import { TrashIcon, CopyIcon } from '@/components/icons/lineIcons';
import MediaPreview from './MediaPreview';
import DocxPreview, { isDocxFile, isLegacyDocFile } from './DocxPreview';
import { FileCode, isTextualFile } from './file-code';
import { isBrowserPlayableVideo, toMediaUrl } from '@/data/media';
import { useBlockComment, BlockCommentButton } from '../_shared/useBlockComment';
import { useInView } from '@/hooks/useInView';
import styles from './MediaBlock.module.less';

export type MediaKind = 'file' | 'video';
export type MediaLayer = 'text' | 'card' | 'view';

export interface MediaAttrs {
  kind: MediaKind;
  src: string;
  name: string;
  size?: number; // 字节
  mimeType?: string;
  layer?: MediaLayer;
  width?: number;
  height?: number;
  align?: 'left' | 'center' | 'right';
}

interface MediaProps {
  attributes: any;
  children?: React.ReactNode;
  pluginId: string;
  element: { id: string; attrs: MediaAttrs } & Record<string, any>;
}

/** 字节 → 可读大小 */
export const formatBytes = (bytes?: number): string => {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;
/** 文件块里也可能是图片：按 MIME 或扩展名判断，用于直接渲染图片预览 */
export const isImageFile = (name = '', mimeType = ''): boolean =>
  /^image\//i.test(mimeType) || IMAGE_EXT_RE.test(name);

/** 文本类文件（可读取正文预览） */

const FileIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
);

const VideoIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="2" y="5" width="14" height="14" rx="2" />
    <polygon points="22 8 16 12 22 16 22 8" />
  </svg>
);

const EyeIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const LayerIcon = ({
  active,
  title,
  onClick,
  children,
}: {
  active: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    title={title}
    className={`${styles.layerBtn} ${active ? styles.layerBtnActive : ''}`}
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    type="button"
  >
    {children}
  </button>
);

const TEXT_LAYER_ICON = (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <line x1="4" y1="7" x2="20" y2="7" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="17" x2="20" y2="17" />
  </svg>
);
const CARD_LAYER_ICON = (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <line x1="3" y1="10" x2="21" y2="10" />
  </svg>
);
const VIEW_LAYER_ICON = (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M8 9h8M8 13h5" />
  </svg>
);

/** 上传进度遮罩（与图片块同款观感）：半透明底 + 文件名 + 进度条 + 百分比 */
const UploadOverlay = ({ progress, kind }: { progress: number; kind: MediaKind }) => {
  const { t } = useTranslation();
  const clamped = Math.min(Math.max(progress ?? 0, 0), 100);
  return (
    <div className={styles.uploadOverlay} contentEditable={false} suppressContentEditableWarning>
      <div className={styles.uploadInfo}>
        {t(kind === 'video' ? 'media.uploadingVideo' : 'media.uploadingFile')}
      </div>
      <div className={styles.progressTrack}>
        <div className={styles.progressBar} style={{ width: `${clamped}%` }} />
      </div>
      <div className={styles.uploadPercent}>{Math.floor(clamped)}%</div>
    </div>
  );
};

const MediaBlock: React.FC<MediaProps> = ({ attributes, children, pluginId, element }) => {
  const editor = useSlateStatic();
  const { attrs } = element;
  const { t } = useTranslation();
  const isSelected = useSelected();
  const readOnly = useReadOnly();

  const kind: MediaKind = attrs?.kind === 'video' ? 'video' : 'file';
  const layer: MediaLayer =
    attrs?.layer === 'text' || attrs?.layer === 'view' ? attrs.layer : 'card';
  const align = attrs?.align === 'center' || attrs?.align === 'right' ? attrs.align : 'left';

  // 只读：图层切换 / 对齐 / 预览 / 复制 / 删除全部隐藏，工具条只留「评论」
  const comment = useBlockComment(
    element.id,
    attrs?.name || t(kind === 'video' ? 'blockPicker.video' : 'blockPicker.file'),
  );

  const [showToolbar, setShowToolbar] = useState(false);
  const [editing, setEditing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  // 上传进度来自模块级瞬态 store（不进 Slate 文档/历史），与图片同一套机制
  useSyncExternalStore(uploadProgressStore.subscribe, uploadProgressStore.getVersion);
  const uploadProgress = uploadProgressStore.get(element.id);
  const isUploading = uploadProgress !== undefined;

  const hideTimerRef = useRef<number | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const attrsRef = useRef(attrs);
  attrsRef.current = attrs;
  const wrapperRef = useRef<HTMLDivElement>(null);

  // 视图层进入可视区后才请求资源：视频、文本预览、Word 解析都等滚到附近再拉，
  // 否则打开一篇长文会把所有媒体块的请求同时发出去。
  const [viewRef, viewInView] = useInView<HTMLDivElement>();

  // 工具栏水平位置：跟住视觉根（卡片/文本/视图层）的中心，而不是通栏 wrapper 的中心，
  // 否则内容靠左时工具栏会飘在右侧空白上。
  const [toolbarLeft, setToolbarLeft] = useState<number | null>(null);
  const updateToolbarLeft = useCallback(() => {
    const node = wrapperRef.current;
    if (!node) return;
    const root = node.querySelector<HTMLElement>('[data-visual-root]');
    if (!root) return;
    const wrapRect = node.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    setToolbarLeft(rootRect.left - wrapRect.left + rootRect.width / 2);
  }, []);

  useEffect(() => {
    if (!showToolbar && !isSelected) return;
    updateToolbarLeft();
    const raf = requestAnimationFrame(updateToolbarLeft);
    const node = wrapperRef.current;
    const ro = node ? new ResizeObserver(updateToolbarLeft) : null;
    if (ro && node) ro.observe(node);
    window.addEventListener('resize', updateToolbarLeft);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', updateToolbarLeft);
    };
  }, [showToolbar, isSelected, layer, align, updateToolbarLeft]);

  const isImage = kind === 'file' && isImageFile(attrs?.name, attrs?.mimeType);
  const isWord = kind === 'file' && isDocxFile(attrs?.name, attrs?.mimeType);
  const isLegacyWord = kind === 'file' && isLegacyDocFile(attrs?.name, attrs?.mimeType);
  const isTextFile =
    kind === 'file' && !isImage && !isWord && isTextualFile(attrs?.name, attrs?.mimeType);
  // 预览模式（readOnly）下，文本文件/图片/Word 直接展开，不需要再点小眼睛打开全局预览
  const effectiveLayer: MediaLayer = readOnly && (isTextFile || isImage || isWord) ? 'view' : layer;

  const getElementPath = useCallback(() => {
    try {
      return ReactEditor.findPath(editor, element as any);
    } catch {
      return null;
    }
  }, [editor, element]);

  const updateAttrs = useCallback(
    (newAttrs: Partial<MediaAttrs>) => {
      const path = getElementPath();
      if (!path) {
        console.warn('[MediaBlock] updateAttrs: path not found', element);
        return;
      }
      try {
        Transforms.setNodes(editor, { attrs: { ...attrsRef.current, ...newAttrs } } as any, {
          at: path,
        });
      } catch (err) {
        console.error('[MediaBlock] updateAttrs failed:', err);
      }
    },
    [editor, getElementPath, element],
  );

  const handleRemove = useCallback(() => {
    const path = getElementPath();
    if (!path) return;
    Transforms.removeNodes(editor, { at: path });
  }, [editor, getElementPath]);

  const handleCopy = useCallback(() => {
    const path = getElementPath();
    if (!path) return;
    copyBlockToClipboard(editor, path);
  }, [editor, getElementPath]);

  const handleAlign = useCallback(
    (next: 'left' | 'center' | 'right') => {
      updateAttrs({ align: next });
    },
    [updateAttrs],
  );

  // 行内视图层（view）时，自动拉取文本正文；未进入可视区前不请求
  useEffect(() => {
    if (effectiveLayer !== 'view' || kind !== 'file' || !isTextFile || !attrs?.src || !viewInView) {
      setTextContent(null);
      return;
    }
    let cancelled = false;
    setTextLoading(true);
    setTextError(null);
    fetch(toMediaUrl(attrs.src))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => {
        if (!cancelled) {
          setTextContent(t);
          setTextLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setTextError(String(err?.message || err));
          setTextLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveLayer, kind, isTextFile, attrs?.src, viewInView]);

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

  const Icon = kind === 'video' ? VideoIcon : FileIcon;
  const typeLabel = t(kind === 'video' ? 'media.video' : 'media.file');

  return (
    <ElementWrapper
      type={kind === 'video' ? BlockElementType.VIDEO_BLOCK : BlockElementType.FILE_BLOCK}
      pluginId={pluginId}
      attributes={attributes}
    >
      <div
        ref={wrapperRef}
        className={styles.wrapper}
        style={{
          // 对齐：内容（卡片/文本/视图层）作为 flex 项跟随 justify 排布
          display: 'flex',
          justifyContent:
            align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          // 只读态正文纸面 pointer-events:none（见 core/index.tsx），这里恢复可交互
          ...(readOnly ? { pointerEvents: 'auto' as const } : null),
        }}
        onMouseEnter={showToolbarHandler}
        onMouseLeave={hideToolbarHandler}
      >
        {(showToolbar || (!readOnly && isSelected)) && (
          <div
            className={styles.toolbar}
            style={toolbarLeft != null ? { left: toolbarLeft } : undefined}
            onMouseEnter={showToolbarHandler}
            onMouseLeave={hideToolbarHandler}
          >
            {readOnly ? (
              <BlockCommentButton
                count={comment.count}
                onComment={comment.openComment}
                className={styles.toolbarButton}
                withLabel={false}
                iconSize={16}
              />
            ) : (
              <>
                <LayerIcon
                  active={layer === 'text'}
                  title={t('media.layerText')}
                  onClick={() => updateAttrs({ layer: 'text' })}
                >
                  {TEXT_LAYER_ICON}
                </LayerIcon>
                <LayerIcon
                  active={layer === 'card'}
                  title={t('media.layerCard')}
                  onClick={() => updateAttrs({ layer: 'card' })}
                >
                  {CARD_LAYER_ICON}
                </LayerIcon>
                <LayerIcon
                  active={layer === 'view'}
                  title={t('media.layerView')}
                  onClick={() => updateAttrs({ layer: 'view' })}
                >
                  {VIEW_LAYER_ICON}
                </LayerIcon>
                <div className={styles.divider} />
                <LayerIcon
                  active={align === 'left'}
                  title={t('alignIndent.left')}
                  onClick={() => handleAlign('left')}
                >
                  <AlignIcon align="left" active={align === 'left'} size={15} />
                </LayerIcon>
                <LayerIcon
                  active={align === 'center'}
                  title={t('alignIndent.center')}
                  onClick={() => handleAlign('center')}
                >
                  <AlignIcon align="center" active={align === 'center'} size={15} />
                </LayerIcon>
                <LayerIcon
                  active={align === 'right'}
                  title={t('alignIndent.right')}
                  onClick={() => handleAlign('right')}
                >
                  <AlignIcon align="right" active={align === 'right'} size={15} />
                </LayerIcon>
                <div className={styles.divider} />
                <button
                  className={styles.toolbarButton}
                  title={t('media.preview')}
                  onClick={() => setPreviewOpen(true)}
                >
                  <EyeIcon />
                </button>
                <BlockCommentButton
                  count={comment.count}
                  onComment={comment.openComment}
                  className={styles.toolbarButton}
                  withLabel={false}
                  iconSize={16}
                />
                <button
                  className={styles.toolbarButton}
                  title={t('blockMenu.copy')}
                  onClick={handleCopy}
                >
                  <CopyIcon size={16} />
                </button>
                <button
                  className={styles.toolbarButton}
                  title={t('blockMenu.delete')}
                  onClick={handleRemove}
                >
                  <TrashIcon size={16} />
                </button>
              </>
            )}
          </div>
        )}

        {/* 文本层 */}
        {effectiveLayer === 'text' && (
          <div
            className={styles.textLayer}
            data-visual-root
            contentEditable={false}
            suppressContentEditableWarning={true}
            onClick={() => setPreviewOpen(true)}
          >
            <span className={styles.textLayerIcon}>
              <Icon size={16} />
            </span>
            <span className={styles.textLayerName}>{attrs?.name || typeLabel}</span>
            <span className={styles.textLayerMeta}>{formatBytes(attrs?.size)}</span>
            {isUploading && <UploadOverlay progress={uploadProgress} kind={kind} />}
          </div>
        )}

        {/* 卡片层 */}
        {effectiveLayer === 'card' && (
          <div
            className={styles.cardLayer}
            data-visual-root
            contentEditable={false}
            suppressContentEditableWarning={true}
          >
            {isImage && attrs?.src ? (
              <img
                className={styles.cardThumb}
                src={toMediaUrl(attrs.src)}
                alt={attrs?.name || typeLabel}
                loading="lazy"
                onClick={() => setPreviewOpen(true)}
              />
            ) : (
              <div className={styles.cardIcon}>
                <Icon size={28} />
              </div>
            )}
            <div className={styles.cardInfo}>
              {editing && !readOnly ? (
                <input
                  className={styles.cardNameInput}
                  value={attrs?.name || ''}
                  placeholder={t('media.namePlaceholder')}
                  onChange={(e) => updateAttrs({ name: e.target.value })}
                  onMouseDown={(e) => e.stopPropagation()}
                  autoFocus
                />
              ) : (
                <div className={styles.cardName} title={attrs?.name}>
                  {attrs?.name || typeLabel}
                </div>
              )}
              {!editing && (
                <div className={styles.cardMeta}>
                  {typeLabel} · {formatBytes(attrs?.size)}
                </div>
              )}
            </div>
            <div className={styles.cardActions}>
              {!readOnly && (
                <button
                  className={styles.cardAction}
                  title={editing ? t('media.done') : t('media.editName')}
                  onClick={() => setEditing((v) => !v)}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                </button>
              )}
              <button
                className={styles.cardAction}
                title={t('media.preview')}
                onClick={() => setPreviewOpen(true)}
              >
                <EyeIcon size={16} />
              </button>
              {attrs?.src && (
                <a
                  className={styles.cardAction}
                  title={t('media.download')}
                  href={toMediaUrl(attrs.src)}
                  download={attrs?.name || undefined}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                </a>
              )}
            </div>
            {isUploading && <UploadOverlay progress={uploadProgress} kind={kind} />}
          </div>
        )}

        {/* 视图层 */}
        {effectiveLayer === 'view' && (
          <div
            ref={viewRef}
            className={styles.viewLayer}
            data-visual-root
            contentEditable={false}
            suppressContentEditableWarning={true}
          >
            {kind === 'video' ? (
              attrs?.src ? (
                isBrowserPlayableVideo(attrs.src) ? (
                  <video
                    className={styles.video}
                    // 未进入可视区不挂 src：避免打开文章就发请求；
                    // 进入后再交给 preload="none"，用户点播放才真正拉流
                    src={viewInView ? toMediaUrl(attrs.src) : undefined}
                    controls
                    preload="none"
                  />
                ) : (
                  // wmv / avi / mkv 等浏览器解不了的格式：别显示黑框，直接告诉用户怎么办
                  <div className={styles.emptyView}>{t('media.unsupportedVideo')}</div>
                )
              ) : (
                <div className={styles.emptyView}>{t('media.emptyVideo')}</div>
              )
            ) : isImage ? (
              attrs?.src ? (
                <div className={styles.viewImageWrap}>
                  <img
                    className={styles.viewImage}
                    src={toMediaUrl(attrs.src)}
                    alt={attrs?.name || typeLabel}
                    loading="lazy"
                    decoding="async"
                    onClick={() => setPreviewOpen(true)}
                  />
                </div>
              ) : (
                <div className={styles.emptyView}>{t('media.unsupported')}</div>
              )
            ) : isWord ? (
              attrs?.src ? (
                // Word 解析会真的请求文件：滚到附近再挂载，先用等高占位撑住布局
                viewInView ? (
                  <DocxPreview src={attrs.src} />
                ) : (
                  <div className={styles.lazyPlaceholder} aria-hidden="true" />
                )
              ) : (
                <div className={styles.emptyView}>{t('media.unsupported')}</div>
              )
            ) : (
              <>
                <div className={styles.viewHeader}>
                  <Icon size={18} />
                  <span className={styles.viewName}>{attrs?.name || typeLabel}</span>
                </div>
                <div className={styles.viewBody}>
                  {/* 未进入可视区 / 正在拉取时都显示加载态，避免块高度先塌再撑开 */}
                  {(textLoading || (isTextFile && textContent === null && !textError)) && (
                    <div className={styles.emptyView}>{t('media.loading')}</div>
                  )}
                  {textError && (
                    <div className={styles.emptyView}>
                      {t('media.previewFailed')}：{textError}
                    </div>
                  )}
                  {!textLoading && !textError && textContent !== null && (
                    <FileCode
                      className={styles.textContent}
                      code={textContent}
                      name={attrs?.name}
                      mimeType={attrs?.mimeType}
                    />
                  )}
                  {!textLoading && !textError && textContent === null && !isTextFile && (
                    <div className={styles.emptyView}>
                      {isLegacyWord
                        ? '旧版 .doc 暂不支持在线预览，请下载后在本地查看（或另存为 .docx 再上传）。'
                        : t('media.unsupported')}
                    </div>
                  )}
                </div>
              </>
            )}
            {isUploading && <UploadOverlay progress={uploadProgress} kind={kind} />}
          </div>
        )}

        {children}

        {previewOpen && (
          <MediaPreview kind={kind} attrs={attrs} onClose={() => setPreviewOpen(false)} />
        )}
      </div>
    </ElementWrapper>
  );
};

export default MediaBlock;
