# myBookEditor 后续规划与工程加固

> 版本：2026-11-12 · 作者：内部技术整理
> 范围：编辑器能力补全、待完善/待优化项、懒加载方案（含目录跳转准确性）、协同可行性、数据兜底策略、外部粘贴增强。
> 所有结论都对照了当前代码，关键位置给到 `文件:行号`，可直接点进去看。

---

## 0. 结论先行

1. **当前真正的性能瓶颈不在数据层，在首屏 JS**：`dist/assets/index-*.js` = **3.2 MB**（未 gzip），编辑器内核 + 全部插件 + drawui + 图标库全在业务 chunk 里。数据层其实已经做了"正文按篇懒加载 + 内存缓存"（`src/data/store.ts:16`）。所以第一优先级是**路由/插件级代码分割**，不是正文虚拟化。
2. **懒加载不要动 Slate 的渲染树**。Slate 的选区、拖拽、标题锚点全部依赖 DOM 与模型的实时映射（`ReactEditor.findPath` / `toDOMNode`）。正文一旦虚拟化，目录（`useHeadings` 用 `querySelectorAll('[data-plugin-id]')` 找 DOM）会立刻失准。正确方向是**把懒加载下沉到"块内容渲染"**：结构常驻、重块（图片/图表/画板/代码块）延迟实例化。
3. **目录跳转准确性的关键不是"滚动算法"，而是"不要依赖 DOM 是否存在"**。目录数据已经能从 Slate 值生成（`useHeadings.extractHeadings`），跳转应当以 **块 id** 为唯一锚点，加"高度预估 + 落位后 1 次校正"兜住占位高度差。
4. **协同可以做，但要分三层递进**：先做"不互相覆盖"（乐观锁 + 409），再做"看得见对方"（SSE presence），最后才谈 CRDT。当前 `POST /api/articles/:id/autosave` 是**整篇全量覆盖、无版本号**，两个人同时编辑一定静默丢改动——这是必须先补的洞。
5. **normalize 兜底值得做，但必须"按篇 + 指纹 + 延迟"**。现在只有挂载后一次 `Editor.normalize(editor, { force: true })`（`src/core/index.tsx:168`），既没有内容级 schema 校验，`src/utils/editor-validator.ts` 还是个没人引用的死代码。全库批量 force normalize 在千篇级别会把服务端和主线程同时打满。
6. **外部粘贴目前是"半成品"**：`<img>` 直接降级成 `[图片]` 纯文本（`withPasteConversion.ts:75`），剪贴板里的图片文件根本没走 `insertData`（`:353` 只看 `text/html`），而上传/压缩管线其实早就有了（`src/data/media.ts:87`）。这块投入产出比最高。

---

## 1. 现状体检

| 维度        | 现状                                                                                       | 位置                                                               |
| ----------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 技术栈      | React 18 + TS + Vite + antd + Slate 0.10x + Less                                           | `package.json`                                                     |
| 数据真相    | `data/articles/<id>.json` 一篇一文件；`data/index.db` 启动时由文件重建                     | `server/services/articles.service.js`                              |
| 正文加载    | 按篇请求 + 内存 `Map` 缓存，列表页不带正文                                                 | `src/data/store.ts:16`、`src/pages/Article.tsx:34-65`              |
| 列表数据    | 启动时一次性拉全量 `articles`（无分页参数），客户端按 50 条切页                            | `src/data/bootstrap.ts:47`、`src/data/articles.ts:9`               |
| 搜索        | 服务端每次请求扫全部 JSON 文件 + 递归抽正文文本，无索引、无分页                            | `server/services/articles.service.js:183`                          |
| 路由        | 全部静态 `import`，无 `React.lazy`                                                         | `src/App.tsx:13`、`:121-139`                                       |
| 分包        | `manualChunks` 只切 node_modules（react/antd/slate/i18n），业务代码全进 index              | `vite.config.ts:13-55`                                             |
| 目录（TOC） | 从 Slate 值提取，通过 `[data-plugin-id]` 查 DOM 定位；滚动时每帧对所有标题读 rect          | `useHeadings.ts:74-91`、`:181-189`                                 |
| 校验        | 仅挂载后 `normalize(force)`；`EditorValidator` 未被任何文件引用                            | `src/core/index.tsx:168`、`src/utils/editor-validator.ts`          |
| 保存        | `PATCH /api/articles/:id/autosave` 提交**整篇 content**，无版本号                          | `server/controllers/articles.controller.js:26`                     |
| 协同        | 无 WebSocket / SSE，无 presence，无锁                                                      | `server/routes/`、`package.json`                                   |
| 评论        | 可写模式落文件；线上静态站退回 localStorage（换设备丢）                                    | `CommentSection.tsx:98-143`                                        |
| 粘贴        | 只吃 `text/html`；`img` → `[图片]`；无 `data.files` 分支                                   | `withPasteConversion.ts:75`、`:353`                                |
| 图片上传    | 已有压缩（≤2560px、JPEG/WebP）+ `/api/upload`；但入口只有 slash 菜单与右键菜单的文件选择器 | `src/data/media.ts:46-111`、`src/plugins/image/uploadImage.ts:143` |
| 数据规模    | 12 篇、正文合计 72 KB、媒体 5.6 MB（当前阶段性能问题被小规模掩盖）                         | `data/articles/`                                                   |

---

## 2. 功能路线

### P0（不做会明显影响可用性）

| 功能           | 理由                                         | 做法要点                                         |
| -------------- | -------------------------------------------- | ------------------------------------------------ |
| 粘贴图片落本地 | 现在粘截图直接丢内容，飞书是保留的           | 见 §6，`insertData` 加 `data.files` 分支         |
| 外链图片本地化 | 文档里存 `https://...`，换域名就全部裂图     | 服务端代理下载 + `data/media` 落盘               |
| 保存冲突检测   | 两个人（或多标签页）同时改会静默覆盖         | `rev` 计数 + `If-Match`，冲突返回 409 + 差异提示 |
| 内容兜底校验   | 坏 JSON 会让整页白屏或交互炸                 | 见 §5，读取侧轻量 repair                         |
| 目录滚动性能   | 长文滚动每帧 O(n) 读 `getBoundingClientRect` | 换 `IntersectionObserver`                        |

### P1（体验补齐，对标飞书）

| 功能             | 说明                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------- |
| 右键菜单字符格式 | 现在右键只有块级操作，B/I/U/S/颜色都得回 FloatBar（需补 `ContextMenu` 入口）          |
| 表格增强         | 合并单元格、列宽拖拽记忆、表头冻结、Tab 到下一格                                      |
| 块级操作         | 多选拖拽、块引用（`@块`）、折叠标题（toggle）、大纲拖拽重排                           |
| 导出             | Markdown / HTML / PDF；`withEditorBehaviors.setFragmentData` 里已有 HTML 骨架，可复用 |
| 图片管理         | 裁剪后原件清理、孤儿媒体回收（扫描引用 ∪ `data/media` 差集）                          |
| 版本历史         | 保存时留快照（`data/.history/<id>/<ts>.json`），支持 diff 与回滚                      |
| 搜索升级         | 建 SQLite FTS5 虚表（正文分片入库），支持高亮片段、分页、按分类/标签过滤              |
| 快捷键面板       | 已有 `Ctrl+B/I/Shift+X/Shift+C`，缺可视化帮助与自定义                                 |

### P2（探索）

- **块级 AI**（续写 / 润色 / 摘要）：服务端已有 `cloud-service` 类能力可接。
- **模板库**：周报/会议纪要/README 模板，本质是"预置 Slate 值 + 变量占位"。
- **发布能力**：单篇生成独立分享页（`/p/:slug`，只读、带 OG 卡片）。
- **数据目录多级**（分类 → 子分类），当前 `meta.json` 是扁平两级。

---

## 3. 懒加载专项

### 3.1 现在为什么不"懒"

三个层面全都没拆：

1. **路由层**：`src/App.tsx` 顶部把所有页面（含整个 `@/core` 编辑器）静态 import，首屏必须等 3.2 MB 解析完。
2. **插件层**：drawui（画板/流程图）、图表、日历、时间轴、代码高亮、Prism 语言包、图标库……全都进主包，即使这篇文档只有两段文字。
3. **渲染层**：`renderElement` 一次性渲染全部块。一篇 300 块的文档 = 300 个块组件 + 所有图片解码。

### 3.2 三层拆分（按投入产出排序）

**L0 · 路由级（1 天，收益最大）**

```tsx
// src/App.tsx
const EditorPage = lazy(() => import('@/core')); // /article/:id、/demo
const Settings = lazy(() => import('@/pages/Settings')); // 设置页很重（主题/壁纸/字体预览）
const RecycleBin = lazy(() => import('@/pages/RecycleBin'));
// <Suspense fallback={<PageSkeleton />}> 包住 <Routes>
```

预期：首页/列表页首屏 JS 降到 ~600 KB（react + antd + 数据层），编辑器按需拉起。

**L1 · 插件级（2-3 天）**

- 把"重块"组件改成 `lazy` + `Suspense`：`drawboard`、`drawio`、`chart`、`timeline`、`calendar`、`code-block`（含 Prism 语言包按需 `import('prismjs/components/prism-xxx')`）。
- 语言包别全量引入：`code-highlighter.ts` 里按 `attrs.language` 动态 import，只有真正的代码块才拉。
- `manualChunks` 从"只切 node_modules"扩到"按插件目录切"：`drawui`、`editor-plugins-heavy` 各成一块。

**L2 · 块内容级（关键，3-5 天）**

不动 Slate 结构，只让**重块的内部渲染**延迟：

```tsx
// 结构常驻：外层 wrapper 永远渲染（保证 data-plugin-id 锚点存在、选区/拖拽可用）
<div data-plugin-id={element.id} data-block-type={element.type}>
  {inView || eager ? <RealImage {...} /> : <BlockSkeleton height={estimateHeight(element)} />}
</div>
```

- `inView` 用**一个共享的 IntersectionObserver**（rootMargin: `600px 0px`）判定，避免每块一个 observer。
- 首屏 8 个块标记 `eager`，其余观察。
- 锚点由 `ElementWrapper` 统一挂在块外层（`src/plugins/element-wrapper/ElementWrapper.tsx:147`），块内怎么懒都不影响 `data-plugin-id` 存在。
- 代码块、图表、画板这类"要执行 JS"的最值得这么做；纯文本段落不要懒（拆了反而增加 React 开销）。
- `estimateHeight` 表：图片用 `attrs.width/height` 算，代码块用行数 × 行高，图表/画板用上次记录的高度或默认 320px。

> 这一步是"懒加载"和"目录准确"能同时成立的原因：**锚点 DOM 始终存在，只是内部内容晚到**。

### 3.3 目录跳转准确性（重点回答）

**问题本质**：`useHeadings` 现在靠 `document.querySelectorAll('[data-plugin-id="<id>"]')` 找 DOM（`useHeadings.ts:181`），再 `getBoundingClientRect().top + scrollY` 算目标位置（`:114`）。一旦目标块还没渲染真实内容（骨架高度 ≠ 真实高度），跳过去的落点就会偏；如果整块被虚拟化掉，`findHeadingElement` 直接返回 `null`，**跳转失效、active 高亮全乱**。

**四条约束（必须同时满足）**

1. **锚点稳定**：每个块有稳定 `id`（现在用 `uuidv4`，复制粘贴会重生成，符合预期），目录项直接存 `id`，不用数组下标。
2. **结构常驻**：块 wrapper 永远渲染（L2 只延迟内部），因此"目标存在"这件事永远成立。
3. **跳转不依赖"渲染完成"**：先算位置 → 滚过去 → 落位后校正。
4. **active 判定与渲染解耦**：用 `IntersectionObserver` 观察标题块，而不是每帧读 rect。

**推荐实现（三段式跳转）**

```ts
async function jumpToHeading(editor, headingId) {
  // ① 数据层先定位：路径来自 Slate 值，不依赖 DOM
  const path = findPathById(editor, headingId);
  const offset = estimateOffset(editor, path); // Σ 前序块高度（估算表）

  // ② 目标块强制 eager（万一它正处在骨架态），滚到位
  markEager(headingId);
  window.scrollTo({ top: offset - 100, behavior: 'smooth' });
  await waitScrollEnd(); // scrollend 事件，Safari 用 300ms 兜底

  // ③ 落位校正：真实高度与估算的差额，只校一次，避免抖动
  const el = document.querySelector(`[data-plugin-id="${headingId}"]`);
  if (el) {
    const delta = el.getBoundingClientRect().top - 100;
    if (Math.abs(delta) > 4) window.scrollBy({ top: delta, behavior: 'auto' });
  }
  setActiveId(headingId); // 程序化滚动期间锁住 active（保留现有逻辑）
}
```

**active 高亮改造**

```ts
// 现在：scroll 事件里 for 每个 heading 读 rect（useHeadings.ts:74-91）
// 改为：一个 IO 观察所有标题块，取"视口顶部之上最近的一个"
const io = new IntersectionObserver(onChange, { rootMargin: '-120px 0px -70% 0px', threshold: 0 });
```

注意两点：

- 目录项文本目前来自 `extractText(node)`，标题里含行内公式/提及会显示成空串——应改为"叶子文本 ∪ void 元素的 `attrs.text/label` 摘要"。
- `extractHeadings` 现在挂在 `editor.onChange` 上，**每次输入都全树遍历**（`useHeadings.ts:146-153`）。改为 200ms debounce + 只在"块数量或 heading 类型变化"时重算（比较 `children.length` 与上一次的 heading id 序列）。

**顺带收益**：把大纲写进索引（`data/index.db` 加 `outline` 列 / `meta.json` 里存 `outline[]`），列表页和分享页就能在没有正文时先渲染目录与阅读进度。

### 3.4 明确不要做的

- **不要对正文做虚拟滚动**。Slate 不支持"部分渲染"：所有交互（选区映射、拖拽落点、`ReactEditor.findPath`、评论锚点、查找替换的 `range`）都要求"块 ↔ DOM"一一对应。强行虚拟化等于自己写一套 Slate 的渲染层。
- 如果将来真到了"单篇 1 万块"的规模，正确路线是**分页/分节文档**（一章一个 JSON、独立编辑器实例 + 章节导航），而不是虚拟列表。

### 3.5 验收指标

| 指标                | 目标                         | 测量方式                               |
| ------------------- | ---------------------------- | -------------------------------------- |
| 首页首屏 JS（gzip） | ≤ 250 KB                     | 对 `dist/assets/*.js` 逐个 gzip 后统计 |
| 编辑器路由首屏 JS   | ≤ 400 KB（不含 drawui/图表） | 同上                                   |
| 目录跳转落点误差    | ≤ 8 px（含图片未解码场景）   | CDP 脚本：jump 后测 `target.top - 100` |
| 跳转失败率          | 0（目标块未渲染也算失败）    | 连续跳转 20 个标题                     |
| 长文滚动帧耗时      | 每帧 ≤ 4 ms                  | Performance 面板采样 500 块文档        |

---

## 4. 协同：可以做，但要分层递进

**现状风险**：`autosave` 是整篇 `content` 覆盖写（`articles.controller.js:26`），没有 `rev`/`updatedAt` 校验。A、B 两人同时编辑 → 后保存的把前者的改动整体抹掉，且**双方都没有任何提示**。

### 阶段 1：不互相覆盖（1-2 天，必须做）

- 文章文件加 `rev: number`（每次保存 +1）与 `updatedAt`。
- 保存请求带 `If-Match: <rev>`；不匹配返回 `409 { serverRev, updatedAt }`。
- 前端策略：弹「这篇已被更新」提示 → 提供「对比后合并 / 覆盖 / 另存为副本」三个出口。
- 多标签页场景：`BroadcastChannel('article:<id>')` 广播保存事件，其他标签页立即提示，不必等冲突。

### 阶段 2：看得见对方（3-5 天，体验分水岭）

- 服务端加 SSE（`GET /api/articles/:id/stream`），比 WebSocket 简单，Express 直接写 `res.write()`。
- 广播两类消息：`saved`（rev 变化）、`presence`（谁在线、光标在哪）。
- 光标位置用**块 id + 块内偏移**（不要用 Slate path，别人的 path 和你不同步）。
- 前端渲染彩色光标 + 顶部"张三正在编辑"。
- 这一阶段就"看起来像协同"了，且不引入 CRDT 的复杂度。

### 阶段 3：真正并发编辑（2-3 周，按需）

技术选型：**Yjs + y-slate（或 y-prosemirror 风格的 binding）+ y-websocket**。

代价与坑必须提前认清：

1. **文档模型要迁移**：`data/articles/<id>.json` 变成 Yjs 快照（`Y.Doc.encodeStateAsUpdate`），或双写"JSON 权威 + CRDT 内存态"。建议后者上线初期更稳。
2. **块 id 必须全局唯一且不复用**——现在 `uuidv4` 满足，但粘贴时 `regenerateIds` 会重造，需要确认 CRDT 端不会把"同 id 不同源"当成同一块。
3. **void 自绘块**（图片/图表/画板/公式/提及）要单独处理：Yjs 里存结构，画板数据仍走 `data/media/drawboards`，只同步路径与版本。
4. **撤销栈**：Yjs 的 undo 是"协作级"的，用户会突然发现撤销掉了别人的输入——需要 `UndoManager` 限定 `trackedOrigins`。
5. **离线**：IndexedDB 持久化 + 重连合并，这块要额外测试（拔网线 10 分钟再回来）。

**不建议**：自研 OT。文本 OT 的对齐算法、块级语义转换、undo 与协作的交互，成本远高于收益。

**结论**：如果只服务个人/少量作者，做到阶段 2 就够；"多人同时编辑同一段"是真需求时再上阶段 3。文档里现在这套"一文件一篇 + 全量 PATCH"在阶段 2 之前完全够用。

---

## 5. 数据兜底与 normalize

### 5.1 现状问题

- 只在挂载后跑一次 `Editor.normalize(editor, { force: true })`（`src/core/index.tsx:168`）。`force` 会跳过脏标记，**整树重算**；万字段落文档在主线程就是几十到上百 ms 的卡顿（首屏白到出内容之间那段空白）。
- 没有内容级 schema 校验：缺 `children`、缺 `id`、`level` 是字符串、图片缺 `width` 都能进库，然后在前端炸。
- `src/utils/editor-validator.ts` 写了一个完整的 `EditorValidator` 类，**没有任何文件引用它**——属于"设计过但没接上"的死代码。

### 5.2 坏数据会长什么样（来自历史踩坑）

| 规则                                    | 坏掉后的表现                                                    | 修复策略                               |
| --------------------------------------- | --------------------------------------------------------------- | -------------------------------------- |
| 每个 element 必有 `children: []` 且非空 | 渲染抛错 / Slate 自动补空文本但仍报错                           | 补 `[{ text: '' }]`                    |
| `id` 必须存在且唯一                     | 目录跳错、拖拽抓错块、评论锚点漂移                              | 缺失或重复 → 重生成 `uuidv4`           |
| `HEADING` 的 `attrs.level` ∈ 1..9 整数  | H0/H12 渲染成默认字号                                           | clamp + 转 number                      |
| 必须有一个 `HEADING_TITLE`              | 文章顶部没有大标题（`withDelete` 只保证"不可删"，不保证"存在"） | 用 `meta.title` 补一个                 |
| `IMAGE_BLOCK.attrs.width/height` 为正数 | 布局抖动、裁剪框错位                                            | 缺省按 16:9 + 400 宽                   |
| `lilist.list_number` 连续               | 编号跳号、`1,2,2,4`                                             | 交给 `sortLilist` 重排（唯一回写入口） |
| `TABLE` 每行列数一致                    | 表格渲染错列                                                    | 按最大列数补空格子                     |
| 未知 `type`                             | `renderElement` 落到默认分支，内容当块渲染                      | 降级 `paragraph`，保留文本             |
| 嵌套深度 ≤ 6                            | 分栏套分栏套表格，样式塌陷                                      | 超限拍平                               |

### 5.3 三层策略（性能友好）

**L1 写入侧（保存前）**

- 前端 `onSave` 前跑 `validateContent(value)`（纯遍历、无 Slate 依赖），返回 `{ ok, issues[] }`。
- 服务端 `autosave`/`update` 再跑一次同样的校验（共享一份规则常量），**拒绝**结构性坏数据（400），**自动修**可修项（补 id / 补空文本）并写入 `data/.logs/repair.log`。
- 成本：O(n) 单次遍历，1 MB 文档 ≈ 5-10 ms，放在保存的防抖窗口里完全可接受。

**L2 读取侧（进编辑器前）**

- `loadArticleContent` 之后做一次 `repairDocument(content)`：只修补"会让渲染炸"的项（缺 id、空 children、非法 level、未知类型），不碰 mark、不重排列表。
- **不要在这里调用 `Editor.normalize(force)`**：让 Slate 自己的懒 normalize 按需处理，只在 `ContentEditable` 首次 commit 后检查一次"是否还有异常"。
- 指纹去重：`repairDocument` 的输入哈希（`content.length + 所有 id 的哈希`）记在内存 `Set`，同一篇第二次进入不再跑。

**L3 离线批量（维护任务）**

- 复用现有 `maintenance.routes`：`POST /api/maintenance/repair?dryRun=1` 扫全库，产出报告（哪篇、哪条规则、修复了什么）。
- 真正执行时分批：每次 50 篇、`await setImmediate()` 让出事件循环，避免 Express 卡死。
- 前端"回收站/维护"页加一个"体检"入口，展示报告。

### 5.4 性能红线

| 场景                      | 阈值                                   | 处理                  |
| ------------------------- | -------------------------------------- | --------------------- |
| 单篇 repair               | ≤ 15 ms（1 MB）                        | 超出则改 Worker       |
| 保存前校验                | ≤ 10 ms                                | 同上                  |
| 批量全库                  | 不阻塞请求（分片 + 让出）              | 超 200 篇转后台脚本   |
| `Editor.normalize(force)` | 只在首次挂载；> 300 块时改 `idle` 调度 | `requestIdleCallback` |

> 一句话：**校验要"到处都有、每次都很轻"，normalize 要"少而准"**。现在最缺的是 L1/L2 这两层轻量校验，而不是更多次 force normalize。

---

## 6. 外部粘贴增强

### 6.1 现在的能力边界

`withPasteConversion.ts` 已支持（`:353` 起）：`table` / `h1-h6` / `pre>code` / `ul-ol-li` / `p`，行内保留 `b/strong`、`i/em`、`u`、`s/del/strike`、`code`、`a`。
缺口：

| 外部内容                                | 现在的结果                                         | 期望                                    |
| --------------------------------------- | -------------------------------------------------- | --------------------------------------- |
| 截图 / 复制的图片文件                   | **完全没有处理**（`insertData` 不看 `data.files`） | 走压缩+上传，插入 `IMAGE_BLOCK`         |
| `<img src="https://...">`               | 变成文本 `[图片]`（`:75`）                         | 下载落 `data/media`，文档存相对路径     |
| `<img src="data:image/png;base64,...">` | 变成 `[图片]`                                      | 转 Blob 落盘（**绝不能留在 JSON 里**）  |
| 任务列表 `<input type=checkbox>`        | 变成普通段落                                       | `TODO_LIST` + `attrs.checked`           |
| `<video>` / `<iframe>`                  | 丢                                                 | `VIDEO_BLOCK` / `EMBED_BLOCK`（存 url） |
| 字号 / 颜色 / 背景色（`style`）         | 丢                                                 | 映射到 `color` / `highlight` mark       |
| 上下标 `<sup>/<sub>`                    | 丢                                                 | 降级纯文本（或加 mark，低优先）         |
| 飞书/Word 表格                          | 结构保留，但列宽/合并丢失                          | 合并单元格（P1 一起做）                 |

### 6.2 图片三条来源的统一管线

```ts
// src/editor-extensions/withPasteConversion.ts —— insertData 最前面加：
const imageFiles = Array.from(data.files ?? []).filter((f) => f.type.startsWith('image/'));
if (imageFiles.length) {
  e.preventDefault();
  for (const file of imageFiles) {
    await insertImageWithProgress(editor, file, insertPath); // 已有：压缩 + /api/upload + 进度条
  }
  return;
}
```

**外链图片**（关键设计）：不要让浏览器直连下载（CORS / 防盗链 / 混合内容都会失败），走服务端代理：

```
POST /api/import/image   { url }
  → 校验 http/https、拒绝私有网段（127/10/192.168/169.254/::1）防 SSRF
  → 限制 10 MB、超时 8s、只接受 image/*
  → 按 sha256 命名落 data/media/images/imported/<hash>.<ext>（天然去重）
  → 返回 { path: 'media/images/imported/xxx.webp' }
```

文档里的 `<img>` 处理顺序：

1. 先插入**占位块**（`attrs.status = 'loading'`，固定 16:9 高度，避免布局跳动）；
2. 并发请求代理（限制 3 并发）；
3. 成功 → `Transforms.setNodes` 写真实 `path` + 宽高，`status` 置 `done`；
4. 失败 → 保留原 `src` 作外链 + `attrs.status = 'remote'`，块上显示一个小角标提示"未本地化"。

> 这一条同时解决 §5 的一个隐患：现在文档里混着外链图，`repair` 无法判断"这图还在不在"。

### 6.3 保真度策略

- **必须保留**：标题层级、列表层级与类型、引用、代码块语言、表格结构、超链接、粗体/斜体/下划线/删除线/行内代码、图片。
- **可以丢**：字体、字号、字间距、精确颜色值（除纯色可映射）、页边距、Word 特有的分节符。
- **明确拒绝**：`<script>`、`on*` 属性、`javascript:` 协议链接（现在 `a[href]` 原样收，需要加白名单）。
- 每次粘贴后给一次轻提示："已忽略 N 项不支持的格式"（可关闭），比静默丢弃体验好。

---

## 7. 其他待完善 / 待优化（代码里挖出来的）

| 问题                            | 影响                                                 | 位置                                       | 建议                                                              |
| ------------------------------- | ---------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------- |
| 右键菜单没有字符格式            | 改加粗必须回 FloatBar，跨块选区时很别扭              | `src/plugins/context-menu/ContextMenu.tsx` | 复用 `toggleMark`，加一行 B/I/U/S                                 |
| 线上静态站评论只存 localStorage | 换设备/清缓存即丢                                    | `CommentSection.tsx:139-143`               | 只读站改为"评论服务"或明确标注"仅本地"                            |
| 搜索无索引、无分页              | 千篇级每次请求扫全库 + 递归抽文本                    | `articles.service.js:183`                  | SQLite FTS5 + 分页                                                |
| 列表一次拉全量                  | 千篇后首屏 JSON 变大                                 | `bootstrap.ts:47`                          | `?page&size`，或先拉 meta + 前 50 条                              |
| 客户端分页                      | 页码只是切片，数据已全在内存                         | `articles.ts:9`                            | 与服务端分页统一                                                  |
| 媒体无回收                      | 裁剪后原件、删文后图片一直留在盘上                   | `data/media/`                              | 定期 orphan 扫描（引用差集）                                      |
| 回收站无过期策略                | `.trash` 无限增长                                    | `data/.trash/`                             | 30 天自动清理 + 保留白名单                                        |
| i18n 硬编码                     | "目录导航""正文加载失败""开始编写文档…" 等是中文写死 | `Outline.tsx:72`、`Article.tsx:148` 等     | 收口到 `locales/*`                                                |
| `EditorValidator` 死代码        | 让人误以为有校验                                     | `src/utils/editor-validator.ts`            | 要么接入 §5 的 L1，要么删掉                                       |
| 无自动化回归                    | 每次靠人眼点名验证                                   | 全项目                                     | 把关键行为写成 CDP 脚本（FloatBar/粘贴/目录跳转），`pnpm test:ui` |
| `useHeadings` 全树重算          | 每次输入都遍历整篇                                   | `useHeadings.ts:146-153`                   | debounce + 变更检测                                               |
| 保存无本地保护                  | 网络断了只显示"保存失败"，改动留在内存               | `Article.tsx:74-86`                        | 失败后写 IndexedDB 队列，恢复后重放                               |

---

## 8. 建议排期（按两周迭代）

**迭代 A（现在 → +2 周）：先把体积和粘贴打下来**

1. L0 路由懒加载 + `manualChunks` 扩插件（§3.2）
2. 粘贴图片三条来源（§6.2）+ `<img>` 代理下载接口
3. 保存冲突检测（§4 阶段 1）
4. 目录跳转三段式 + IO active（§3.3）
   验收：首屏 JS ≤ 250 KB；粘截图/网页图 10 例全部落本地；双标签页编辑有冲突提示；20 次目录跳转误差 ≤ 8 px。

**迭代 B（+3 → +4 周）：兜底与体验**

1. 内容校验 L1/L2（§5.3）+ 维护页"体检"
2. 右键菜单字符格式、表格增强（合并单元格 / 列宽记忆）
3. 搜索 FTS5 + 服务端分页
4. 评论/回收站/媒体回收的收尾策略
   验收：故意注入 10 类坏数据，全部能打开且不白屏；千篇造数据下搜索 P95 < 150 ms。

**迭代 C（按需）：协同阶段 2**

- SSE presence + 彩色光标 + 在线提示；再评估是否进阶段 3（Yjs）。

---

## 附录 A：问题 → 代码位置索引

| 主题                         | 位置                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| 静态路由 / 无 lazy           | `src/App.tsx:13`、`:121-139`                                                                  |
| 分包规则只切 node_modules    | `vite.config.ts:13-55`                                                                        |
| 主包 3.2 MB                  | `dist/assets/index-*.js`                                                                      |
| 目录 DOM 依赖                | `src/components/Outline/useHeadings.ts:181-189`                                               |
| 目录滚动 O(n) rect           | `src/components/Outline/useHeadings.ts:74-91`                                                 |
| 目录全树重算                 | `src/components/Outline/useHeadings.ts:146-153`                                               |
| 正文按篇加载 + 缓存          | `src/pages/Article.tsx:34-65`、`src/data/store.ts:16`                                         |
| 列表全量拉取                 | `src/data/bootstrap.ts:47-71`                                                                 |
| 搜索扫全库                   | `server/services/articles.service.js:183`                                                     |
| 保存全量覆盖                 | `server/controllers/articles.controller.js:26`                                                |
| 粘贴不吃 files               | `src/editor-extensions/withPasteConversion.ts:353-373`                                        |
| `<img>` → `[图片]`           | `src/editor-extensions/withPasteConversion.ts:75`                                             |
| 图片上传/压缩管线            | `src/data/media.ts:46-111`、`src/plugins/image/uploadImage.ts:103-160`                        |
| 图片插入入口（仅文件选择器） | `src/editor-extensions/slash/SlashMenu.tsx:16`、`src/plugins/context-menu/ContextMenu.tsx:23` |
| 只 normalize 一次            | `src/core/index.tsx:168-170`                                                                  |
| 未被引用的校验器             | `src/utils/editor-validator.ts`                                                               |
| 评论只读模式落 localStorage  | `src/components/comments/CommentSection.tsx:139-143`                                          |
| 字符格式实现（B/I/U/S/代码） | `src/plugins/marks.ts`、`src/components/FloatBar/index.tsx`                                   |
