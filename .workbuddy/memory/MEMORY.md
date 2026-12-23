# myBookEditor 记忆

## 构建/分包

- build `export-static-data.mjs && tsc -b && vite build`；校验 `node node_modules/typescript/bin/tsc -b`。
- 路由级 lazy，`<Suspense>` 只包 `<Routes>`；manualChunks 把 `vite/preload-helper` 切 `vite-helper`（否则首屏带 drawui-vendor）；重依赖全动态 import；App 静态树内不许静态 import slate；chart-utils 只 import type；build 开 esbuild.pure(log/debug/info/table/trace/dir)+drop debugger，勿用 drop:['console']；pure 会连参数删。截图只放 `.workbuddy/`。

## HEADING_TITLE

- `type:'heading-title'` attrs{author,date} children[{text}]；withDelete 保最后一个不可删只可清空；编辑器不自动补；新建/demo/真实 JSON 顶部都要有。

## Slate 坑

- slate 的 Element/Node/Text 起别名；类型根 `core/types.ts`；新 mark 加进 CustomText。
- void 改数据 `Editor.nodes({voids:true,match})`+`Transforms.setNodes({attrs},{at:path,voids:true})`。
- 软换行 `insertText(editor,'\n')`+`[data-slate-string]{white-space:pre-wrap}`；跨块选区用 `mode:'highest'` 不用 above；match 里用 isBlock 前先 `Element.isElement(n)` 守卫。
- `editor.marks` 只在折叠光标有效，格式激活/toggle 要遍历选区文本（`plugins/marks.ts#isMarkActive`）。
- 浮层按钮 `onMouseDown={e=>e.preventDefault()}`。`splitNodes` 克隆 attrs(含 id)→在 `withStructureGuard` apply 拦 `split_node` 换 id。
- 合法块判断 `!Element.isElement(c)||Editor.isInline(editor,c)`（isBlock(text) 恒 true）。自愈禁 push，用 Transforms.insertNodes，批量 withoutNormalizing 倒序插。

## lilist / 块

- `attrs.lilist={list_type,list_id,list_number,list_custom,list_path?}`；段落看 indent、标题看 level；同组=同 list_id+type；`sortLilist` 唯一回写入口；`list_custom` 只许往后跳（≤计数器无效并清掉）；不自动合并列表。
- TODO_LIST 勾选 `attrs.checked`；`handleTodoListEnter` 空项转段落；回车分发 `handleEnter.ts` 代码块→hint 内部行→lilist→TODO_LIST→insertBreak。
- 表格自愈 `withTableStructure.ts` 挂 `core/index.tsx`；`withTable.ts` 的 extensions 无人消费。

## 约定 / i18n

- 插件 `src/plugins/<name>/`，核心 `src/core/*.tsx`。复杂插件工具条 hover 300ms/离开 300ms/取消 pending timer/选中常显，照抄 `Image.tsx`。
- 视觉块只读只留「评论」（`_shared/useBlockComment.tsx`），wrapper 要 pointerEvents:'auto'；块评论 key `block:<id>`。提示块 `attrs.label||t('hintBlock.labels.'+type)`。
- locales 7 语言，改前先 Read；块名 `blockPicker.*`。

## 粘贴 / 草稿

- `plugins/image/pasteImages.ts`：同步插 image（blob/外链）→异步上传→换 `/media/...`；换 url 必须 `HistoryEditor.withoutSaving(editor,fn)`（写成 editor.withoutSaving 静默失效）。
- insertData：内部 fragment→原逻辑；图片 files→纯图；text/uri-list；text/html；有 files 但 html 有文字不能当纯图。`htmlToBlocks` 的 img 按 url 匹配异步本地化。
- 草稿不变量：服务端未确认保存成功，localStorage 必留最新正文（`data/draft.ts`）：先写本机→请求→成功才 clearDraft；有草稿=上次没存上，别比时间戳；恢复=灌编辑器并立刻提交。beforeunload 仅在 hasDraft 时拦，另挂 pagehide→flushDraft。`AppErrorBoundary` 在 App 外，快照在 getDerivedStateFromError 抓。

## drawui

- 快捷键抽屉 portal 到 body z-index 500 被画板全屏 10000 盖住→Drawboard.module.less 改 10001 且 `:global(body .drawui-shortcut-drawer)`；双击无 src 老画板会自动新建 drawboards 文件。

## 数据层

- 真相 `data/articles/<id>.json`（元数据+正文，进 git）；`data/index.db`(sqlite,忽略) 从文件重建，正文永不入库；media 存相对地址。
- 后端 server/ express+node:sqlite 端口 3001，vite 代理 /api、/media；`pnpm dev`=`scripts/dev.mjs` 同起两者，只跑 vite 会回退示例只读（查 `getDataState().source==='api'`）。删除 rename 到 data/.trash/ 不 unlink；批量改 JSON 用 Edit/Write 别用裸脚本。
- `.main` 240px 左栏仅 `.mainDoc`；视觉自验 `pnpm shot --url … --out x.png`。
