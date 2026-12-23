// 编辑器核心（core/BookEditor）
//
// 职责：
//   1. 创建并组合所有 Slate withXxx 编辑器扩展（历史、代码块、Markdown、
//      编辑器行为劫持、删除劫持等），最外层 withDelete 确保删除逻辑最先拦截。
//   2. 初始化 Slate / Editable，挂载渲染 renderElement/renderLeaf，
//      并装配 DocBar / FloatBar / ContextMenu 等全局工具层。
//   3. 装配全局键盘事件分发与代码块 decorate。
//
// 设计：从 components/Editor 抽离，作为项目的编辑器运行核心，便于单独测试、
//       替换上层 UI 壳子或二次开发包装。
import { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import type { Descendant } from 'slate';
import { createEditor, Editor } from 'slate';
import { Slate, Editable, withReact } from 'slate-react';
import { withHistory } from 'slate-history';
import CommentSection from '@/components/comments/CommentSection';
import AntdThemeBridge from '@/components/AntdThemeBridge';
import type { CommentItem } from '@/data/comments';
import {
  MenuProvider,
  ContextMenu,
  SelectionProvider,
  DocBarProvider,
  DocBar,
  withInlineFormula,
  withMention,
  withHyperlink,
  withCountdown,
  withCalendar,
  withTimeline,
  withChart,
  withEmbed,
  withHintBlock,
  MentionController,
  InlineCommentProvider,
  InlineCommentBadges,
  InlineCommentPopover,
} from '@/plugins';
import {
  withCodeBlock,
  withMarkdownShortcuts,
  withEditorBehaviors,
  withDelete,
  withBlockSelection,
  withLilist,
  withPasteConversion,
  withStructureGuard,
  ensureUniqueIds,
  installStructureInspector,
} from '@/editor-extensions';
import { withSlashCommand, SlashMenu } from '@/editor-extensions/slash';
import { TrailingAddZone } from '@/plugins/docbar/TrailingAddZone';
import { withColumns, withTableStructure } from '@/plugins';
import { initialValue as demoInitialValue } from '@/utils/initial-value';
import { createKeyDownHandler } from '@/events/keyboard';
import { codeDecorate } from '@/utils/code-decoration';
import { subscribePrismLanguages } from '@/utils/code-highlighter';
import { searchDecorate, useFindReplace } from '@/components/find-replace';
import FloatBar from '@/components/FloatBar';
import { setWordCount } from '@/components/WordCount/store';
import { countWords } from '@/utils/word-count';
import { useEditorMode } from '@/context/EditorContext';
import { useTheme } from '@/context/ThemeContext';
import { renderElement } from './renderElement';
import { RenderLeaf } from './renderLeaf';
import { PAGE_WIDTH_NORMAL } from '@/enums';
import { useNonEditableCaretGuard } from '@/editor-extensions/useNonEditableCaretGuard';
import { handleGapDoubleClick } from '@/editor-extensions/gap-dbl-click';

interface EditorProps {
  readOnly?: boolean;
  /** 初始文档内容（如文章正文）；不传则用内置的全功能示例文档 */
  initialValue?: Descendant[];
  /** 文档自动保存用的本地存储 key；传空字符串则关闭持久化 */
  persistKey?: string;
  /** 防抖后的保存回调（如提交到后端）。与 persistKey 可同时使用 */
  onSave?: (value: Descendant[]) => void;
  /** 底部评论的存储槽位（一般传文章 id）；不传则共用 default 槽位 */
  commentKey?: string;
  /** 底部评论的种子评论：只有示例文档传入，真实文档保持为空 */
  commentSeed?: CommentItem[];
}

// 文档正文持久化：评论锚点（comments 标记）就写在文档数据里，若不落盘，
// 刷新后文档重置为初始值，评论高亮/角标会一并消失。
const DOC_PERSIST_KEY = 'mybook-editor-content-v1';

function loadPersistedDoc(key: string): Descendant[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Descendant[]) : null;
  } catch {
    return null;
  }
}

export default function BookEditor({
  readOnly = false,
  initialValue = demoInitialValue,
  persistKey = DOC_PERSIST_KEY,
  onSave,
  commentKey = 'default',
  commentSeed,
}: EditorProps) {
  const { setEditor, globalFont } = useEditorMode();
  const { isDarkMode } = useTheme();
  const { matches, currentIndex } = useFindReplace();
  // 有持久化时，优先用上次保存的文档（含评论标记），否则用传入的初始值
  const [initial] = useState<Descendant[]>(() =>
    persistKey ? (loadPersistedDoc(persistKey) ?? initialValue) : initialValue,
  );
  // 行内评论会话变化时自增，强制 Editable 重算 decoration（core 的 onChange 是 no-op）
  const [, setCommentTick] = useState(0);
  const forceCommentRender = useCallback(() => setCommentTick((t) => t + 1), []);
  // 代码高亮语言包是异步按需加载的：加载完成后自增，改变 decorate 的引用，
  // 触发 slate-react 重新收集 decoration（否则已渲染的代码块不会重新着色）。
  const [prismVersion, setPrismVersion] = useState(0);
  useEffect(() => subscribePrismLanguages(() => setPrismVersion((v) => v + 1)), []);
  const editor = useMemo(
    () =>
      // 结构守卫放在最外层：它的 normalizeNode 必须抢在 Slate 默认规则之前跑，
      // 否则空容器会被塞 { text: '' }，容器身份翻转后块级子节点会被 unwrap。
      withStructureGuard(
        withDelete(
          withPasteConversion(
            withEmbed(
              withChart(
                withTimeline(
                  withCalendar(
                    withCountdown(
                      withEditorBehaviors(
                        withSlashCommand(
                          withBlockSelection(
                            withLilist(
                              withHyperlink(
                                withColumns(
                                  withTableStructure(
                                    withHintBlock(
                                      withMention(
                                        withInlineFormula(
                                          withMarkdownShortcuts(
                                            withCodeBlock(withHistory(withReact(createEditor()))),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    [],
  );

  // 把 editor 实例注册到 EditorContext，供 header 中的全局组件使用；
  // 同时挂到 window/globalThis，调试时可在控制台直接打印 window.editor 看数据结构
  useEffect(() => {
    setEditor(editor);
    setWordCount(countWords(editor.children));
    (window as any).editor = editor;
    (globalThis as any).editor = editor;
    return () => {
      setEditor(null);
      setWordCount(0);
      delete (window as any).editor;
      delete (globalThis as any).editor;
    };
  }, [editor, setEditor]);

  // 全局守卫：非文本插件（图片/图表/日历/倒计时/drawio/公式/时间轴/嵌入…）及其装饰层内
  // 点击时阻止浏览器移动光标，避免"随便点点出现异常光标"。对所有插件统一生效。
  useNonEditableCaretGuard(!readOnly);

  useEffect(() => {
    // 挂载时先做一次全量规范化，再修掉 split_node 历史遗留的重复 / 缺失 id
    Editor.normalize(editor, { force: true });
    // 只读态（文章浏览）不动文档，避免浏览时产生写操作
    if (!readOnly) ensureUniqueIds(editor);
    // 仅开发环境生效：结构被某个 op 弄脏时打印 op 类型与路径，生产构建里是空函数
    installStructureInspector(editor);
  }, [editor, readOnly]);

  const keyboardHandler = useMemo(() => createKeyDownHandler(editor), [editor]);
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!readOnly) {
        keyboardHandler(e);
      }
    },
    [keyboardHandler, readOnly],
  );
  // 双击复杂插件之间的缝隙 → 插入空段落并落焦（否则两块相邻时无落点可放光标）
  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (readOnly) return;
      if (handleGapDoubleClick(editor, e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [editor, readOnly],
  );
  // onChange 不再打印 editor 数据；需要看数据结构时控制台直接打 window.editor。
  // 落盘与上报统一走 400ms 防抖：persistKey 存在写 localStorage，onSave 存在提交给调用方。
  const saveTimer = useRef<number | null>(null);
  const latestValue = useRef<Descendant[] | null>(null);
  // 用 ref 存回调：卸载时 flush 才能拿到最新值，而不是首次渲染的闭包
  const persistKeyRef = useRef(persistKey);
  const onSaveRef = useRef(onSave);
  persistKeyRef.current = persistKey;
  onSaveRef.current = onSave;

  const flush = useCallback((value: Descendant[]) => {
    const key = persistKeyRef.current;
    if (key) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* 忽略存储异常 */
      }
    }
    onSaveRef.current?.(value);
  }, []);

  const handleChange = useCallback(
    (value: Descendant[]) => {
      latestValue.current = value;
      // 右下角字数气泡实时跟随正文（只走独立 store，不触发页面重渲染）
      setWordCount(countWords(value));
      if (!persistKey && !onSave) return;
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = null;
        flush(value);
      }, 400);
    },
    [persistKey, onSave, flush],
  );

  // 卸载时补交一次：打完字立刻切页，不会丢掉还没到防抖时间的那次改动
  useEffect(
    () => () => {
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
        if (latestValue.current) flush(latestValue.current);
      }
    },
    [flush],
  );

  // 合并代码高亮 + 查找高亮两种装饰（行内评论高亮由 renderLeaf 直接读叶子数据渲染，不走这里）
  const decorate = useCallback(
    (entry: Parameters<typeof codeDecorate>[0]) => {
      const code = codeDecorate(entry);
      const search = searchDecorate(matches, currentIndex, entry);
      return [...code, ...search];
    },
    // prismVersion 参与依赖是刻意为之：语言包异步加载完成后需要换新引用，
    // Editable 才会重新收集 decoration（exhaustive-deps 看不出这层因果）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matches, currentIndex, prismVersion],
  );

  return (
    // antd 主题桥下沉到这里：编辑器和 /demo 都走这个入口，
    // 首页不再因为它而把整包 antd 拉进首屏
    <AntdThemeBridge>
      <Slate editor={editor} initialValue={initial} onChange={handleChange}>
        <SelectionProvider>
          <MenuProvider>
            {!readOnly && <MentionController isDark={isDarkMode} />}
            {!readOnly && <SlashMenu />}
            <DocBarProvider>
              <InlineCommentProvider onCommentChange={forceCommentRender}>
                {/* ContextMenu 需要用到行内评论（菜单里的「评论」），
                  故必须放在 InlineCommentProvider 内部 */}
                {!readOnly && <ContextMenu />}
                <DocBar />
                {!readOnly && <FloatBar />}
                <InlineCommentBadges />
                <InlineCommentPopover />
                <div
                  data-paper
                  style={{
                    maxWidth: PAGE_WIDTH_NORMAL,
                    margin: '0 auto',
                    padding: '40px 65px',
                    // 暗黑模式：编辑纸去掉背景和边框，让底层壁纸透出来
                    // 浅色壁纸（html.light-wallpaper）：纸面用 --lw-paper 柔和底色代替纯白
                    border: isDarkMode
                      ? 'none'
                      : '1px solid var(--lw-paper-border, rgba(232,232,232,0.9))',
                    borderRadius: '8px',
                    backgroundColor: isDarkMode ? 'transparent' : 'var(--lw-paper, #fff)',
                    // 注意：这里【不能】用 backdrop-filter / filter / transform 之类的属性！
                    // 它们会让纸面成为 position:fixed 子元素的包含块，导致图片选中框、
                    // 缩放手柄（ResizeHandle 是 fixed 定位）脱离图片本体。
                    // 「照片壁纸透出来但仍可读」改为在壁纸层做柔化（见 wallpapers/index.ts 的 blur/veil）。
                    boxShadow: isDarkMode ? 'none' : undefined,
                    minHeight: '500px',
                    pointerEvents: readOnly ? 'none' : 'auto',
                    fontFamily: globalFont,
                    transition: 'background-color 0.2s, border-color 0.2s, box-shadow 0.2s',
                  }}
                >
                  <Editable
                    className="caret-theme"
                    renderElement={renderElement}
                    renderLeaf={RenderLeaf}
                    placeholder="开始编写文档..."
                    style={{
                      minHeight: '500px',
                      outline: 'none',
                    }}
                    decorate={decorate}
                    onKeyDown={handleKeyDown}
                    onDoubleClick={handleDoubleClick}
                    readOnly={readOnly}
                  />
                  {/* 尾部幽灵空行：悬浮最后一个 block 下方显示 +，点击才真正生成空段落（仅编辑模式） */}
                  {!readOnly && <TrailingAddZone />}
                  {/* 全文评论：和正文同属一张「纸」，背景（含壁纸染色）连续，
                    不会在正文和评论之间出现纸张边框 / 色差接缝 */}
                  <CommentSection storageKey={commentKey} seed={commentSeed} />
                </div>
              </InlineCommentProvider>
            </DocBarProvider>
          </MenuProvider>
        </SelectionProvider>
      </Slate>
    </AntdThemeBridge>
  );
}
