# myBookEditor 后续规划与工程加固

> 版本：2026-12-07（已按当前代码回填）
> 范围：已完成能力盘点、新需求、懒加载、数据兜底、导入导出、粘贴能力与遗留问题。
> 图例：✅ 已完成 · 🟡 部分完成 · ⬜ 待做 · ⏸ 暂缓
> 说明：早期版本里的部分代码行号已随迭代漂移，本文只保留文件名；具体以仓库为准。

---

## 0. 当前结论

1. **首屏与路由拆分已完成**：所有页面走 `React.lazy`，首页不再带编辑器，编辑器按路由拉起。当前真正的大块是 `drawui-core`（约 2.38 MB）、`chart-vendor`（约 1.15 MB）、`emoji-vendor`（约 510 KB）、`antd-vendor`（约 462 KB），它们只在对应场景加载。
2. **粘贴与图片链路已闭环**：剪贴板图片文件、`<img>` 外链、`data:` 图片、任务列表都能正确落成块；外链图片走服务端代理本地化（`/api/upload/remote`）。
3. **导入/导出 MVP 已上线**：支持 Markdown、Word(.docx) 导入；支持单篇导出 Word / Markdown。富插件（画板/图表/公式/视频等）在导入导出里按占位或降级处理。
4. **还没做的关键项**：导入预览/批量导入、HTML/PDF 导出、搜索 FTS5 + 分页、右键字符格式、目录跳转三段式、L2 块内容懒加载。
5. **协同与冲突检测暂缓**：当前按「单作者」使用，不引入 `rev`/`If-Match`、SSE presence、CRDT；多标签页覆盖作为已知风险接受。
6. **画板仍有独立缺口**：`imageUpload` 未接入、崩溃恢复/缩略图缓存/错误态未做，详见 [drawboard-audit-and-drawio-interop.md](./drawboard-audit-and-drawio-interop.md)。

---

## 1. 已完成（不要再排期）

| 能力                 | 现状                                                                                 | 位置                                                                 |
| -------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| L0 路由级懒加载      | ✅ 所有页面 `lazy` + `Suspense`，首页不再带编辑器                                    | `src/App.tsx`                                                        |
| 插件按需加载         | 🟡 drawboard / chart / docx-preview / emoji / katex 已拆块；drawui-core 仍是独立大块 | `vite.config.ts`、各插件 `index.ts`                                  |
| 粘贴图片（三种来源） | ✅ `data.files`、`<img>`、`data:` 都会转成图片块并上传                               | `src/editor-extensions/withPasteConversion.ts`、`src/plugins/image/` |
| 外链图片本地化       | ✅ 服务端代理下载 + `/data/media/images/imported` 落盘                               | `server/routes/media.routes.js`、`server/services/media.service.js`  |
| GFM 任务列表粘贴     | ✅ 宽松列表 `<li><p><input checkbox>` 也能识别成 TODO_LIST                           | `withPasteConversion.ts`                                             |
| 目录滚动性能         | ✅ 滚动 100ms 节流 + 标题提取 200ms 去抖                                             | `src/components/Outline/useHeadings.ts`                              |
| 草稿保护             | ✅ 本地草稿队列、刷新/崩溃恢复、保存失败保留改动的底子                               | `src/data/draft.ts`、`src/pages/Article.tsx`                         |
| 孤儿媒体维护         | ✅ 设置页「资源维护」可扫描/清理无引用媒体                                           | `src/pages/Settings.tsx`、`server/services/maintenance.service.js`   |
| 表格能力             | ✅ 合并单元格、列宽拖拽、表头行（headerRows）                                        | `src/plugins/table/`                                                 |
| Word 导出            | ✅ 标题/段落/格式/列表/代码/引用/图片/表格/链接；富插件占位                          | `src/data/export-word.ts`、`src/pages/Article.tsx`                   |
| Markdown 导出        | ✅ front matter + H1，与导入形成往返；图片/表格/列表/行内格式保留，合并单元格摊平    | `src/data/export-markdown.ts`、`src/pages/Article.tsx`               |
| 回收站过期           | ✅ 超过 30 天自动清理（启动 + 打开回收站时），`TRASH_RETENTION_DAYS` 可覆盖          | `server/services/trash.service.js`                                   |
| Markdown / Word 导入 | ✅ 单篇导入，自动补 `heading-title`、提取标题/摘要、图片落盘、重名加序号             | `src/data/import-document.ts`、`server/services/import.service.js`   |
| 画板阅读态           | ✅ 阅读模式挂只读 `CanvasBoard`，可平移缩放；Esc 让位快捷键抽屉                      | `src/plugins/drawboard/DrawboardEditor.tsx`                          |
| draw.io 嵌入         | ✅ 已有独立的 drawio 插件（非画板格式互通）                                          | `src/plugins/drawio/`                                                |

---

## 2. 新需求（2026-12 起）

### 2.1 导入增强

- ⬜ **导入预览**：选完文件先弹窗确认标题、摘要、分类、标签，并列出「哪些图片/格式被降级」，再创建文章。
- ⬜ **批量导入**：一次拖多个 `.md/.docx`，按文件名排序，逐篇报告成功/失败/降级项。
- ⬜ **按分类导入**：从分类页导入时自动归入当前分类；预览弹窗里可改。
- ⬜ **Word 公式**（可选）：OMML → 文本/KaTeX，做不了就继续明确丢弃。

### 2.2 导出增强

- ✅ **Markdown 导出**：与导入形成往返，适合备份和迁移；front matter 带标题/摘要。
- ⬜ **HTML / PDF 导出**：HTML 可复用 `withEditorBehaviors.setFragmentData` 的骨架；PDF 建议走打印样式或服务端无头浏览器。
- ⬜ **批量导出**：按分类/全部导出 Word 或 Markdown 的 zip。
- ⬜ **画板/图表导出成图片**：当前在 Word 里是占位文字；需要先做画板快照、图表截图，再嵌入 docx。
- ⬜ **导出选项**：是否包含评论、是否包含作者/日期、纸张与页边距。

### 2.3 数据与体验补强

- ⏸ **版本历史**：已改为手动「复制副本」备份，不引入自动快照。
- ✅ **回收站过期**：30 天自动清理（启动 + 打开回收站时），可用 `TRASH_RETENTION_DAYS` 覆盖；白名单未做。
- ✅ **内容兜底**：读取侧 `repairDocument` + 列表页常驻「修复」（二次确认后写库）；保存前校验未做（见 §4）。
- ⬜ **右键菜单字符格式**：补 B/I/U/S/行内代码，跨块选区时不必回 FloatBar。
- ⬜ **目录跳转三段式 + IntersectionObserver active**（见 §3.3）。
- ⬜ **粘贴剩余项**：`<video>` / `<iframe>`、字号/颜色/背景色映射、上下标（见 §6）。
- ⬜ **i18n 收口**：目录导航、正文加载失败、导出/导入提示等中文字面量进词典。
- ⬜ **搜索 FTS5 + 服务端分页**：千篇级再做；列表页同步改服务端分页。
- ⬜ **L2 块内容懒加载**（见 §3.2）。
- ⬜ **画板图片上传与恢复**：见画板审计文档 P0-1/P0-4/P0-6/P0-7。

---

## 3. 懒加载专项

### 3.1 三层状态

| 层级        | 状态 | 说明                                                                    |
| ----------- | ---- | ----------------------------------------------------------------------- |
| L0 路由级   | ✅   | 页面全部 `lazy`；编辑器、设置、回收站不再进首屏                         |
| L1 插件级   | 🟡   | drawboard/chart/docx/emoji/katex 已拆；`prismjs` 语言包仍可继续按语言拆 |
| L2 块内容级 | ⬜   | 结构常驻、内部延迟实例化；纯文本段落不拆                                |

### 3.2 L2：块内容级（未做）

不动 Slate 结构，只让重块的内部渲染延迟：

```tsx
// 结构常驻：外层 wrapper 永远渲染（保证 data-plugin-id 锚点存在、选区/拖拽可用）
<div data-plugin-id={element.id} data-block-type={element.type}>
  {inView || eager ? <RealImage {...} /> : <BlockSkeleton height={estimateHeight(element)} />}
</div>
```

- `inView` 用一个共享的 `IntersectionObserver`（`rootMargin: 600px 0px`），不要每块一个。
- 首屏前 8 个块标记 `eager`，其余观察。
- 值得懒的：图片、代码块、图表、画板；不值得懒的：纯文本段落。
- 高度估算：图片用 `attrs.width/height`，代码块用行数 × 行高，图表/画板用默认 320px。

### 3.3 目录跳转准确性

现状：滚动性能已修（100ms 节流 + 200ms 去抖），但跳转仍是「一次 `scrollTo` + 每 100ms 遍历标题 rect」，图片/画板未解码时落点会偏。active 判定仍靠滚动事件遍历。

待做：

1. 跳转以**块 id** 为唯一锚点，先在 Slate 值里定位，不依赖 DOM 是否渲染。
2. 目标块强制 eager → 滚动 → `scrollend` 后按真实 rect 校正一次（±4px 内不校）。
3. active 改用一个 `IntersectionObserver` 观察标题块，取视口顶部之上最近的一个。
4. 标题文本提取兼容行内公式/提及等 void 元素，避免空标题。

### 3.4 明确不要做

- 不要对正文做虚拟滚动：Slate 的选区、拖拽、目录锚点、评论锚点都依赖「块 ↔ DOM」一一对应。
- 万块级文档的正确路线是分页/分节，而不是虚拟列表。

### 3.5 验收指标

| 指标                | 目标                         |
| ------------------- | ---------------------------- |
| 首页首屏 JS（gzip） | ≤ 250 KB                     |
| 编辑器路由首屏 JS   | ≤ 400 KB（不含 drawui/图表） |
| 目录跳转落点误差    | ≤ 8 px（含图片未解码场景）   |
| 跳转失败率          | 0（连续 20 个标题）          |
| 长文滚动帧耗时      | 每帧 ≤ 4 ms（500 块文档）    |

---

## 4. 数据兜底与 normalize（读取侧已接入）

### 4.1 现状

- 只在挂载后跑一次 `Editor.normalize(editor, { force: true })`（`src/core/index.tsx`）。
- 读取侧：列表页「修复」按钮调用 `repairDocument`，二次确认后才写库（`src/data/repair-document.ts`）。
- 保存前仍没有内容级 schema 校验：缺 `children`、缺 `id`、`level` 是字符串、图片缺宽高都能进库。
- 零引用的 `src/utils/editor-validator.ts` 已删除。

### 4.2 需要兜住的坏数据

| 规则                                    | 坏掉后的表现         | 修复策略                    |
| --------------------------------------- | -------------------- | --------------------------- |
| 每个 element 必有非空 `children`        | 渲染抛错             | 补 `[{ text: '' }]`         |
| `id` 存在且唯一                         | 目录跳错、拖拽抓错块 | 缺失/重复 → 重生成 `uuidv4` |
| `HEADING.attrs.level` ∈ 1..9 整数       | H0/H12 渲染异常      | clamp + 转 number           |
| 必须有一个 `HEADING_TITLE`              | 顶部没有大标题       | 用 `meta.title` 补一个      |
| `IMAGE_BLOCK.attrs.width/height` 为正数 | 布局抖动             | 缺省按 16:9 + 400 宽        |
| `lilist.list_number` 连续               | 编号跳号             | 交给 `sortLilist` 重排      |
| `TABLE` 每行列数一致                    | 表格错列             | 按最大列数补空格子          |
| 未知 `type`                             | 默认分支渲染错乱     | 降级 `paragraph`，保留文本  |

### 4.3 三层策略

- **L1 写入侧**：保存前跑 `validateContent(value)`，服务端再跑同一份规则；拒绝结构性坏数据，可修项自动修并记日志。
- **L2 读取侧**：`loadArticleContent` 之后做一次 `repairDocument(content)`，只修「会让渲染炸」的项；用输入指纹去重，同一篇第二次进入不再跑。
- **L3 离线批量**：维护接口 `POST /api/maintenance/repair?dryRun=1` 扫全库，分批 + 让出事件循环，前端展示报告。

### 4.4 性能红线

| 场景                      | 阈值                                 |
| ------------------------- | ------------------------------------ |
| 单篇 repair（1 MB）       | ≤ 15 ms                              |
| 保存前校验                | ≤ 10 ms                              |
| 批量全库                  | 不阻塞请求（分片 + 让出）            |
| `Editor.normalize(force)` | 只在首次挂载；> 300 块时改 idle 调度 |

---

## 5. 导入导出专项

### 5.1 已实现

**导入**

- `.md/.markdown`：`marked` → HTML → `htmlToBlocks`；front matter 取 `title/summary`；首个 H1 作为标题并移入 `heading-title`。
- `.docx`：服务端 `mammoth` → 语义化 HTML（文本、段落、简单表格、图片）；图片直接落盘 `data/media/images/imported/`，按内容哈希去重；EMF/WMF 等浏览器不支持的格式用占位图。
- 图片：`/media` 直接用；外链/data: 走已有上传管线；导入后自动补宽高。
- 标题重名自动加 `(2)`；只读模式隐藏入口。

**导出 Word**

- 纯前端 `docx` 库动态 import（独立 chunk，约 175 KB），不点导出不加载。
- 支持：大标题 + 作者/日期、H1–H6、段落与行内格式、列表/任务列表、代码块、引用/提示块、图片、表格、分割线、超链接。
- 降级：画板/图表/drawio/公式/视频/附件/嵌入块 → 占位文字；外链图 CORS 失败 → 文字地址；分栏摊平。

### 5.2 待做

- 导入预览 + 分类/标签 + 批量导入。
- Markdown/HTML/PDF 导出、批量 zip。
- 画板/图表转图片后嵌入 Word（依赖画板快照能力）。
- 导入/导出规则与降级项写进用户文档。

### 5.3 验收

- Markdown 往返：导入 → 导出 Markdown → 再导入，块类型与文本不丢。
- Word 往返：导出 → mammoth 回读，标题/列表/表格/图片存在。
- 批量导入 10 篇：失败项有明确原因，成功项顺序正确。
- 导出含 20 张图片的文档：全部内嵌或明确降级，不中断。

---

## 6. 外部粘贴能力边界

当前已支持：`table` / `h1-h6` / `pre>code` / `ul-ol-li` / `p` / 任务列表 / 图片（文件、外链、data:）/ 基础行内格式（b/i/u/s/code/a）。

| 外部内容                   | 现在的结果                          | 状态 |
| -------------------------- | ----------------------------------- | ---- |
| 截图 / 复制的图片文件      | 压缩上传后插入图片块                | ✅   |
| `<img src="https://...">`  | 服务端代理下载并落盘                | ✅   |
| `<img src="data:...">`     | 转 Blob 上传，不把 base64 写进 JSON | ✅   |
| 任务列表 checkbox          | 转 TODO_LIST + `attrs.checked`      | ✅   |
| 表格列宽 / 合并单元格      | 结构、colspan/rowspan 保留          | ✅   |
| `/media/...` 图片          | 保留（导入 Word 图片也依赖这条）    | ✅   |
| `<video>` / `<iframe>`     | 丢弃                                | ⬜   |
| 字号 / 颜色 / 背景色       | 丢弃                                | ⬜   |
| 上下标 `<sup>/<sub>`       | 丢弃                                | ⬜   |
| 脚本 / 事件属性 / 危险链接 | 依赖浏览器粘贴行为，未做白名单清洗  | ⬜   |

> 粘贴后建议给一次轻提示：「已忽略 N 项不支持的格式」，比静默丢弃体验好。

---

## 7. 其他问题清单（代码里挖出来的）

| 问题                     | 状态 | 影响                           | 位置                                       |
| ------------------------ | ---- | ------------------------------ | ------------------------------------------ |
| 右键菜单没有字符格式     | ⬜   | 改加粗要回 FloatBar            | `src/plugins/context-menu/ContextMenu.tsx` |
| 搜索无索引、无分页       | ⬜   | 千篇级每次请求扫全库           | `server/services/articles.service.js`      |
| 列表一次拉全量           | ⬜   | 千篇后首屏 JSON 变大           | `src/data/bootstrap.ts`                    |
| 客户端分页               | ⬜   | 页码只是内存切片               | `src/data/articles.ts`                     |
| 回收站无过期策略         | ✅   | 已按 30 天自动清理             | `server/services/trash.service.js`         |
| i18n 硬编码              | ⬜   | 目录/加载/导入导出提示写死中文 | `Outline.tsx`、`Article.tsx` 等            |
| `EditorValidator` 死代码 | ✅   | 已删除                         | —                                          |
| `useHeadings` 全树重算   | ✅   | 已加 200ms 去抖                | `useHeadings.ts`                           |
| 保存无本地保护           | ✅   | 草稿队列 + 恢复                | `src/data/draft.ts`                        |
| 媒体无回收               | ✅   | 设置页可扫描/清理              | `Settings.tsx`、`maintenance.service.js`   |
| 图片上传管线             | ✅   | 压缩 + `/api/upload`           | `src/data/media.ts`                        |
| 表格合并/列宽/表头       | ✅   | 已具备                         | `src/plugins/table/`                       |

### 7.1 仍值得顺手处理的小项

| 小项                                | 状态 | 说明                                                      |
| ----------------------------------- | ---- | --------------------------------------------------------- |
| 新建同名文章直接 409                | ⬜   | 导入已自动加序号，手动新建仍只弹 409                      |
| 删除/恢复后前端缓存未失效           | ⬜   | 再打开旧链接可能命中 `/api/articles/:id` 404              |
| avif 回退与 `broken.png` 死链       | 🟡   | 图片占位已改 SVG，但 avif 分支仍有静默失败                |
| FloatBar `mousemove` 每帧重渲染     | ⬜   | 拖动选区时开销偏高                                        |
| 输入正文每键写 `sessionStorage`     | ⬜   | 可加 300–500ms 去抖                                       |
| `meta.json` 无进程内锁              | ⬜   | 单人使用风险低，写分类时仍可能丢更新                      |
| 标签索引 O(n²)                      | ⬜   | 文章量小可接受，千篇级要改 Map 聚合                       |
| 首页后台预热重建目录                | ⬜   | 当前只用空闲时间，规模化后可提前                          |
| 评论静态回退 `localStorage`         | ⬜   | 多人不可见，属于已有设计取舍，需在产品上说明              |
| `isLocalizableImageUrl` 100 KB 上限 | ⬜   | 内联 base64 图片不本地化的边界，需确认是否符合预期        |
| drawio 外层权限仍是静态             | ⬜   | 与画板权限同属「只读校验只在 UI 层」                      |
| 图片 URL 判断在三处重复             | ⬜   | 建议抽 `isHttpUrl/isDataUrl/isLocalMedia` 到 `src/utils/` |

---

## 8. 建议排期（2026-12 起，不含协同）

**迭代 A：数据安全与导入闭环**

1. 保存前校验 L1 + 维护页「体检」（读取侧修复已上线）
2. 导入预览 + 分类/标签 + 批量导入

**迭代 B：导出补齐与体验**

1. HTML/PDF 导出 + 批量导出 zip（Markdown 导出已完成）
2. 右键菜单 B/I/U/S
3. 目录跳转三段式 + IO active
4. i18n 硬编码收口

**迭代 C：性能与规模**

1. L2 块内容懒加载
2. 搜索 FTS5 + 服务端分页
3. 画板图片上传/崩溃恢复（见画板审计文档）

---

## 9. 协同：暂缓

当前定位是单作者、单人使用，**本期不做**：

- 不做 `rev`/`If-Match` 冲突检测；
- 不做 SSE presence / 彩色光标；
- 不做 Yjs/CRDT。

已知风险：两个标签页同时编辑同一篇时，后保存的会覆盖先保存的。等出现真实多人协作需求，再按「乐观锁 → presence → CRDT」三段式推进。

---

## 10. 附录：关键文件索引

| 主题           | 位置                                                               |
| -------------- | ------------------------------------------------------------------ |
| 路由懒加载     | `src/App.tsx`                                                      |
| 分包规则       | `vite.config.ts`                                                   |
| 目录提取与滚动 | `src/components/Outline/useHeadings.ts`                            |
| 粘贴转换       | `src/editor-extensions/withPasteConversion.ts`                     |
| 图片上传/压缩  | `src/data/media.ts`、`src/plugins/image/uploadImage.ts`            |
| 导入           | `src/data/import-document.ts`、`server/services/import.service.js` |
| 导出 Word      | `src/data/export-word.ts`                                          |
| 导出 Markdown  | `src/data/export-markdown.ts`                                      |
| 导出共用工具   | `src/data/export-shared.ts`                                        |
| 草稿保护       | `src/data/draft.ts`                                                |
| 保存           | `server/services/articles.service.js`                              |
| 搜索           | `server/services/articles.service.js`                              |
| 资源维护       | `server/services/maintenance.service.js`                           |
| 画板审计       | `docs/drawboard-audit-and-drawio-interop.md`                       |
