# 画板（Drawboard）现状审查、优化清单与 draw.io 互通方案

> 版本：2026-12-07（已按当前代码回填）
> 图例：✅ 已完成 · 🟡 部分完成 · ⬜ 待做
> 审查范围：`src/plugins/drawboard/`、`src/data/media.ts`、`server/services/drawboard.service.js`，以及 `drawui-core@0.7.0` / `drawui-react@0.7.0` 的公开 API。
>
> 对照参考：`src/plugins/drawio/`（项目里已有的 draw.io 嵌入块，可直接复用其存储与 SVG 处理思路）。
>
> 结论先行：**权限与阅读态已经补齐**；**图片持久化（`imageUpload`）、远程加载覆盖、崩溃恢复仍是 P0 缺口**；**导出/导入 .drawio 仍未实现**。

---

## 0. 结论速览

| 问题                        | 结论                                                                          | 状态  |
| --------------------------- | ----------------------------------------------------------------------------- | ----- |
| 外部权限参数（read / edit） | 已接入 `permission`；阅读态挂只读 `CanvasBoard`，可平移缩放                   | ✅    |
| 阅读态渲染链路              | 阅读态与编辑态共用 `CanvasBoard`，不再只依赖静态 PNG                          | ✅    |
| 画板文件导出到 draw.io      | **目前不能**；技术上可行，需要写 drawui Shape → mxGraph 的适配层              | ⬜ P1 |
| 导入 .drawio 变成画板内容   | **目前不能**；主流基础图形/文本/连线可高保真映射，复杂样式需要降级策略        | ⬜ P1 |
| 图片持久化                  | 未接 `imageUpload`，画板里粘贴/上传的图片是 `blob:` 临时地址，**刷新即丢**    | ⬜ P0 |
| 缩略图与预览                | 卡片缩略图仍是同步全量重绘、无缓存、无懒加载；图片/图标未预加载               | ⬜ P0 |
| 保存可靠性                  | Esc 已让位快捷键抽屉；页面卸载、远程加载覆盖、写两次文档、错误静默仍未处理    | 🟡 P0 |
| 性能                        | 关闭时强制 PNG 编码已修；仍有无效 `getBoundingClientRect`、死代码、缩略图阻塞 | 🟡 P1 |
| Word 导出里的画板           | 当前导出为占位文字；需要先有画板快照/PNG 能力                                 | ⬜ P1 |

**本轮已修复**：外部权限与只读画布、Esc 让位快捷键抽屉、`onSnapshot` 为空时不再编码 PNG。

---

## 1. 现状盘点

### 1.1 代码地图

| 文件                                                                                                        | 职责                                                                       |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [Drawboard.tsx](../src/plugins/drawboard/Drawboard.tsx)                                                     | 文档里的画板块：缩略图、工具栏、拖拽缩放、评论入口、全屏编辑状态、数据提交 |
| [DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx)                                         | 全屏编辑器：挂载 `CanvasBoard`、Esc 退出、阅读态静态预览、关闭时回写数据   |
| [DrawboardPreview.tsx](../src/plugins/drawboard/DrawboardPreview.tsx)                                       | 静态预览：`renderToCanvas` + `toDataURL`，卡片和阅读态共用                 |
| [drawboard-fit.ts](../src/plugins/drawboard/drawboard-fit.ts)                                               | 内容包围盒估算与相机计算（其中一部分是未使用代码）                         |
| [drawboard-utils.ts](../src/plugins/drawboard/drawboard-utils.ts)                                           | 元素类型、attrs 类型、block 评论 key                                       |
| [index.ts](../src/plugins/drawboard/index.ts)                                                               | 插件注册、插入空画板、快捷键                                               |
| [media.ts](../src/data/media.ts)                                                                            | `saveDrawboard` / `loadDrawboard`，落盘到 `data/media/drawboards/*.json`   |
| [drawboard.service.js](../server/services/drawboard.service.js)                                             | 服务端读写画板 JSON 文件                                                   |
| [Drawio.tsx](../src/plugins/drawio/Drawio.tsx) / [DrawioEditor.tsx](../src/plugins/drawio/DrawioEditor.tsx) | 已有的 draw.io 嵌入块：远程 iframe + `attrs.xml` + `attrs.content`（SVG）  |

### 1.2 数据流

```text
插入画板
  └─ Slate 元素 attrs: { data?: Shape[], src?: string, width, height }
       │
       ├─ 编辑：全屏 CanvasBoard
       │    └─ onChange → liveDataRef（编辑期不 setState，避免 Slate 全树重渲染）
       │         └─ 关闭 → 先内联写 attrs.data 兜底
       │              └─ saveDrawboard → 上传 JSON → attrs.src 替换 attrs.data
       │
       ├─ 本地预览：attrs.data / liveData
       │
       └─ 旧文档：只有 attrs.src → loadDrawboard(src) → remoteShapes
```

关键约束：

- `attrs.data` 是旧格式的内联数据，`attrs.src` 是新格式的独立文件路径。
- `liveData` 只在关闭后刷新；编辑期间只写 `liveDataRef`。
- 阅读态挂只读 `CanvasBoard`（`permission="read"`）；卡片缩略图仍用 `DrawboardPreview` 的静态 PNG。
- 画板的 JSON 就是 `Shape[]`，没有版本号、没有 schema 校验。

### 1.3 已经具备的能力

| 能力                 | 状态         | 说明                                                                                                           |
| -------------------- | ------------ | -------------------------------------------------------------------------------------------------------------- |
| 卡片缩略图           | 有           | `renderToCanvas` 2 倍图，最长边 1600                                                                           |
| 拖拽缩放卡片         | 有           | 鼠标松开才写回 Slate，避免每帧历史记录                                                                         |
| 块级评论             | 有           | `block:<id>` 作为 rangeKey，仅块级，不锚定图形                                                                 |
| 全屏编辑             | 有           | 门户 + 锁页面滚动 + Esc 退出                                                                                   |
| 对齐/边距            | 有           | `useBlockAlign`，与图片块共用逻辑                                                                              |
| 本地落盘             | 有           | 关闭时保存到 `data/media/drawboards`                                                                           |
| drawui 原生能力      | 有           | 约 50 个 ShapeType、29 个图形接口；支持表格、思维导图、UML、图标、图片、连线、富文本、模板、撤销、网格、主题等 |
| drawui 原生导出/导入 | 有，但入口深 | 工具栏自带 PNG/SVG/PDF 下载、JSON 下载与 JSON 导入（`downloadImage` / `downloadJSON` / `importJSON`）          |
| 只读预览             | 有           | 阅读态挂只读 `CanvasBoard`，可平移缩放；卡片缩略图仍用静态 PNG                                                 |
| draw.io 格式互通     | 无           | 既不能导出 `.drawio`，也不能导入 `.drawio`                                                                     |

---

## 2. 待完善（Bug 与一致性问题）

### 2.1 P0：会丢内容或直接违背需求

| 编号    | 问题                                           | 位置                                                                                                                                                      | 影响                                                                                                                                 | 建议                                                                                                                                |
| ------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| P0-1 ⬜ | **图片没有接 `imageUpload`**                   | [DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx#L154-L162) 只传了 `data/themeColor/language/onChange/onReady`                          | drawui 会退回 `URL.createObjectURL(file)`，图形带 `temporary: true`，**刷新页面图片全部失效**                                        | 接入现有媒体上传接口，拿到永久 URL；保存前用 `collectTemporaryImageSrcs` 检查残留临时图片并提示                                     |
| P0-2 ✅ | **外部权限参数已接入**                         | [DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx)：外层 `read/edit` 已映射到 `permission`，阅读态挂只读 `CanvasBoard`                   | 已按方案 A 解决：只读时不能修改，仍可平移/缩放查看                                                                                   | 保持；后续只补「权限从 edit 降为 read 时先落盘再锁定」                                                                              |
| P0-3 🟡 | **Esc 仅让位快捷键抽屉，仍会打断就地文字编辑** | [DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx#L83-L93) 用 `addEventListener('keydown', ..., true)` 捕获阶段监听                      | 双击图形编辑文字时按 Esc，drawui 自己的 "退出文字编辑" 收不到事件，整个画板被关闭                                                    | 判断事件是否发生在 `input/textarea/contenteditable` 或 drawui 文字编辑层，是则放行                                                  |
| P0-4 ⬜ | **远程加载可能覆盖编辑中的最新数据**           | [Drawboard.tsx](../src/plugins/drawboard/Drawboard.tsx#L82-L101)：`loadDrawboard` 回来后无条件写 `liveDataRef.current`                                    | 打开旧画板后立刻开始画，若远程加载较慢此时才返回，会把用户刚画的内容覆盖；关闭时提交的是旧文件内容                                   | 加载回调里加 `if (editingRef.current \|\| dirtyRef.current) return`；或用 `AbortController` 在进入编辑时取消加载                    |
| P0-5 ✅ | **阅读态已改用只读 CanvasBoard**               | [DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx)；卡片缩略图仍走 [DrawboardPreview.tsx](../src/plugins/drawboard/DrawboardPreview.tsx) | 阅读态问题已解决；卡片缩略图仍是同步快照，不等图片/图标加载，且 `keepMainCluster` 会剔除"远离主簇"的图形                             | 阅读态保持；缩略图后续补图片/图标预加载，并评估是否去掉主簇过滤                                                                     |
| P0-6 ⬜ | **保存仍有两个窗口**                           | [Drawboard.tsx](../src/plugins/drawboard/Drawboard.tsx#L113-L150)                                                                                         | ① 页面直接关闭/刷新时，异步 `fetch` 可能被中断；② 每次关闭先内联写一次 `attrs.data`、成功后再写 `src`，产生两次文档变更/两条撤销记录 | 页面卸载用 `visibilitychange/pagehide` + `fetch(keepalive)` 或 `sendBeacon`；文档写入用 `Editor.withoutSaving` 包裹，避免污染撤销栈 |
| P0-7 ⬜ | **远程加载失败被静默吞掉**                     | 同 L96-L98：`catch(() => setRemoteShapes([]))`                                                                                                            | 文件损坏/网络失败时画板直接变空白，用户以为内容丢了                                                                                  | 增加错误态 + 重试按钮；保留 `attrs.src`，不要覆盖成空数组                                                                           |

### 2.2 P1：体验、维护性与数据安全

| 编号     | 问题                           | 位置                                                                                                                                                                                                                                        | 影响                                                                  | 建议                                                                                                         |
| -------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| P1-1 ✅  | **关闭时已按需生成 PNG**       | [DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx#L56-L76)：`onSnapshotRef.current?.(main.toDataURL('image/png'))` 的参数会先求值                                                                                          | 即使父组件没传 `onSnapshot`，`toDataURL` 也会执行；大画板关闭明显卡顿 | 先判断 `onSnapshotRef.current` 再编码；或直接删除这段已无调用方的逻辑                                        |
| P1-2 ⬜  | **渲染期读布局**               | [Drawboard.tsx](../src/plugins/drawboard/Drawboard.tsx#L291)：`const bounds = cardRef.current?.getBoundingClientRect()`，且 `bounds` 未被使用                                                                                               | 每次渲染强制同步布局                                                  | 删除该死变量；确需尺寸时用 `useLayoutEffect` + `ResizeObserver`                                              |
| P1-3 ⬜  | **死代码与无用探针**           | [drawboard-fit.ts](../src/plugins/drawboard/drawboard-fit.ts)：`measureContentRect` / `resolveContentRect` / `cameraForRect` / `probeRenderer` 无调用方                                                                                     | 增加包体、误导维护者                                                  | 删除；仅保留 `estimateContentRect` 与 `keepMainCluster`                                                      |
| P1-4 ⬜  | **文案硬编码中文**             | [DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx#L117) 的"只读预览 · Esc 退出"；[Drawboard.tsx](../src/plugins/drawboard/Drawboard.tsx#L312) 与 [L339](../src/plugins/drawboard/Drawboard.tsx#L339) 的 `title="添加评论"` | 多语言环境不可用                                                      | 收进 i18n 词典                                                                                               |
| P1-5 ⬜  | **服务端没有校验与原子写**     | [drawboard.service.js](../server/services/drawboard.service.js)                                                                                                                                                                             | 任意大 JSON 都能写入；写一半崩溃会留下坏文件                          | 限制请求体大小与图形数量；`tmp` 写入后 `rename`；保存前校验 `Shape[]` 基本结构（单人使用，不做并发冲突检测） |
| P1-6 ⬜  | **没有版本历史**               | 全链路                                                                                                                                                                                                                                      | 误操作/误保存无法回滚                                                 | 保存时按内容哈希留最近 N 个版本；或在画板内提供"历史快照"                                                    |
| P1-7 ⬜  | **没有崩溃恢复**               | 编辑期只写内存 ref                                                                                                                                                                                                                          | 浏览器崩溃/误关标签，整场编辑丢失                                     | 编辑期每 5 到 10 秒把 `liveDataRef` 写 `sessionStorage`，重新打开时提示恢复                                  |
| P1-8 ⬜  | **缩略图不持久化**             | `DrawboardPreview` 每次挂载重算                                                                                                                                                                                                             | 长文档滚动/切换页面重复解码、重复渲染                                 | 以内容哈希为 key 缓存缩略图，存 IndexedDB 或服务端旁路文件                                                   |
| P1-9 ⬜  | **没有画板标题/描述/标签**     | 数据模型只有 `attrs`                                                                                                                                                                                                                        | 多个画板难管理，导出文件也只能叫 `drawui`                             | 增加 `title`、`description`；导出时用标题做文件名                                                            |
| P1-10 ⬜ | **评论只到块级**               | `blockRangeKey(element.id)`                                                                                                                                                                                                                 | 无法针对某个图形讨论                                                  | 评论锚点增加 `shapeId`；选中图形时展示对应评论                                                               |
| P1-11 ⬜ | **主题色与页面背景不持久化**   | `themeColor="#3b82f6"` 硬编码                                                                                                                                                                                                               | 用户无法统一画板风格，夜间模式也可能突兀                              | 把主题、背景、网格开关存进 attrs；或跟随文档主题                                                             |
| P1-12 ✅ | **阅读态已可平移缩放**         | 只读 `CanvasBoard`                                                                                                                                                                                                                          | 已解决：阅读态可平移、缩放查看                                        | 保持；如后续需要小地图，再单独评估                                                                           |
| P1-13 ⬜ | **没有统一导出入口与文件命名** | 工具栏只有原生下拉                                                                                                                                                                                                                          | 用户找不到"导成 draw.io/PNG/PDF"的明确入口                            | 全屏头部增加"导出"菜单，卡片工具栏增加"导出"快捷项                                                           |

### 2.3 P2：库侧问题（建议反馈给 drawui）

| 编号 | 问题                                        | 说明                                                                                                                                                                                                                                    |
| ---- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P2-1 | **只做 UI 防，不做 API 防**                 | `setPermission('read')` 后，`insertTemplate`、`setShapes`、`undo`、`redo`、`deleteSelected`、`paste`、`insertImageFiles` 等 public 方法都不检查权限；React 还把实例挂到 `window.__drawuiEditor`，任何脚本都能解权。**只读不是安全边界** |
| P2-2 | **`mode` 与 `permission` 冲突时 UI 会脱节** | 外部同时传 `permission="read"` + `mode="edit"` 时，React 本地模式状态会停在 `edit`，核心仍是 read；权限升回 edit 后工具栏出现但画布仍旧只读，直到手动切一次                                                                             |
| P2-3 | **切阅读时瞬态没清干净**                    | `setMode('read')` 只在 `activeTool !== 'select'` 时切工具；正在框选/拖动时切阅读，`brushRect`、`snapGuides` 可能残留                                                                                                                    |
| P2-4 | **外部降权不触发 `onModeChange`**           | 外部把 `permission` 改成 read 时只改本地状态，不通知宿主                                                                                                                                                                                |
| P2-5 | **阅读态平移/缩放也触发 `onChange`**        | `notifyListeners` 在阅读平移时也会调用，宿主按 `onChange` 存盘会把纯视角变化当成内容变更                                                                                                                                                |
| P2-6 | **文档与实现不一致**                        | `showModeSwitch` 注释称"只读权限下永远不渲染"，实际会渲染一个不可点的静态"阅读"标识                                                                                                                                                     |

---

## 3. 待增加的功能

### 3.1 P0：直接影响可用性

1. **图片上传接入**（⬜ 未做，P0）
   - 用项目现有上传接口实现 `imageUpload`。
   - 对历史 `temporary` 图片做迁移：打开时检测、提示、批量转存。
2. **权限接入**（✅ 已完成）
   - 外层文档 read → 画板 `permission="read"`；外层 edit → `permission="edit"`。
   - 明确"画板内部切换"是否可见：`showModeSwitch` 由产品决定。
3. **`.drawio` 导出**（⬜ 未做，P1）
   - 先做单向、可降级的导出；保持"我们的 JSON 是唯一真源"。
4. **`.drawio` 导入**（⬜ 未做，P1）
   - 先支持未压缩 XML、基础图形、文本、连线、分组；复杂图形给降级选项。
5. **崩溃恢复**（⬜ 未做，P1）
   - 编辑期定时写 `sessionStorage`；重进画板时提示恢复。
6. **缩略图缓存**（⬜ 未做，P1）
   - 内容哈希 + 本地缓存，避免长文档重复渲染。
7. **画板快照导出**（⬜ 未做，P1）
   - 为「Word 导出」提供 PNG：优先复用编辑器 `getContentBounds` + 离屏渲染，失败再降级占位。

### 3.2 P1：把体验补齐

| 功能                | 价值             | 说明                                        |
| ------------------- | ---------------- | ------------------------------------------- |
| 画板标题/描述       | 管理与导出的基础 | 导出 `.drawio` 时作为 diagram name 与文件名 |
| 导出菜单            | 可发现性         | PNG/SVG/PDF/JSON/.drawio 统一入口           |
| 版本历史            | 数据安全         | 最近 N 版，支持预览与回滚                   |
| 只读分享链接        | 阅读体验         | 服务端返回只读视图，权限交给后端            |
| 图形级评论          | 协作基础         | `shapeId` 锚点                              |
| 模板库/图形搜索     | 提效             | 复用 drawui 模板能力                        |
| 多页/分区           | 大图管理         | 一个画板多页，对应 draw.io 多 diagram       |
| 网格/吸附设置持久化 | 编辑手感         | 网格开关、吸附强度、标尺                    |
| 深色主题            | 一致性           | 画板背景、缩略图背景、连线颜色适配          |

### 3.3 P2：长期能力

- 多人在线协作（需要 CRDT/OT，成本高）。
- 图层管理与批量显隐/锁定。
- 标尺、参考线、对齐分布增强。
- 移动端触控手势与无障碍键盘操作。
- 画板内搜索与大纲。
- Mermaid / PlantUML / AI 生成图表（生成后落成原生 Shape）。

---

## 4. 性能现状与优化方案

### 4.1 当前热点

| 热点            | 原因                                                         | 影响                                                              |
| --------------- | ------------------------------------------------------------ | ----------------------------------------------------------------- |
| 缩略图全量渲染  | `renderToCanvas` 同步渲染 + `toDataURL`，2 倍图、最长边 1600 | 主线程阻塞，大画板卡片出现卡顿                                    |
| 主簇检测        | `estimateContentRect` 做聚类，最坏 O(n²)                     | 图形多时预览明显变慢                                              |
| 关闭时 PNG 编码 | `onSnapshot` 参数先求值，回调为空也会 `toDataURL`            | 关闭大画板卡一下                                                  |
| 渲染期读布局    | `getBoundingClientRect()` 在 render 中执行且结果未使用       | 每次渲染强制同步布局                                              |
| 无懒加载        | 文档里所有画板卡片挂载即渲染                                 | 长文档首屏重、内存高                                              |
| 远程重复加载    | 每个卡片各自 `loadDrawboard`，无请求去重/缓存                | 切换页面重复请求，弱网下白屏久                                    |
| 评论计数        | 每个画板 `threads.filter` 全量扫一遍                         | 评论多、画板多时 O(N×M)                                           |
| 编辑期 onChange | 拖动/缩放会持续回调                                          | 目前只写 ref，问题不大；但接入阅读态 CanvasBoard 后需过滤相机变化 |

### 4.2 优化方案

#### 方案 1：缩略图管线重构

- 用 **内容哈希**（对 shapes 做稳定序列化后哈希）作为缓存 key。
- 缩略图存 `IndexedDB` 或服务端旁路文件（如 `xxx.thumb.png`），卡片只读缓存。
- 卡片渲染用 `IntersectionObserver` 懒触发；未进入视口显示骨架占位。
- 缩略图分辨率分两档：
  - 卡片：最长边 600 到 800，够用即可；
  - 导出/全屏：按需全量渲染。
- 用 `URL.createObjectURL(blob)` 代替 `dataURL`，减少 base64 体积与字符串内存；卸载时 `revokeObjectURL`。
- 编辑期间不刷新缩略图，关闭后再算（现有策略保留）。

#### 方案 2：把重计算移出关键路径

- `estimateContentRect` 增加空间索引（网格哈希）或设置阈值：图形数 > N 时跳过主簇过滤，直接按全部内容取包围盒。
- 预览渲染放到 `requestIdleCallback`；连续变化做 200 到 300ms 防抖。
- 若渲染器依赖 DOM/字体，无法直接进 Worker，可退化为"分帧渲染 + 可取消"。
- 阅读态如果挂 `CanvasBoard`，缩略图与画布共用图片/图标缓存，避免重复解码。

#### 方案 3：加载缓存与请求治理

- `loadDrawboard` 增加内存 LRU（key 用 `src`），成功结果缓存；同一路径并发请求复用同一个 Promise。
- 服务端为 `/media` 增加 `Cache-Control` / `ETag`，命中 304。
- 组件卸载或路径变化时 `AbortController.abort()`，避免旧请求覆盖新状态。
- 加载失败展示错误占位与重试，不要静默置空。

#### 方案 4：包体与首屏

- `DrawboardEditor` 里的 `CanvasBoard` 走 `React.lazy` 动态导入，只有打开全屏时才加载 drawui-react 全量代码。
- 删除 `drawboard-fit.ts` 中未使用的探针渲染器与测量函数。
- 卡片预览只需要 core 的渲染器，不需要 React 组件树。
- 评估 `drawui-react` 是否支持按需引入工具栏/样式表，避免首屏加载所有面板样式。

#### 方案 5：文档级监听与状态

- 每个卡片一个 `mouseup` 监听（拖拽时）可以接受，但键盘/全局监听尽量收敛到文档级单例。
- 评论按 `rangeKey` 建一次索引 `Map`，所有卡片共享；不要每个卡片 filter 全量。
- Slate 元素避免每帧 setState（现有 ref 策略正确，继续保持）。
- `bounds` 等渲染期布局读取全部移除。

#### 方案 6：保存路径

- `attrs.data` 兜底只在"首次保存/没有 src/保存失败"时写；已有 src 时直接覆盖文件，避免双写。
- 文档节点写入用 `Editor.withoutSaving`，避免两条撤销记录。
- 页面卸载走 `pagehide` + `fetch(..., { keepalive: true })` 或 `sendBeacon`。
- 服务端原子写 + gzip + 大小限制 + 结构校验。

#### 建议的性能验收指标

- 40 个图形拖拽保持 60fps（代码注释里已有实测基线）。
- 卡片缩略图在空闲时生成，单张 P95 不超过 50ms；超过 200 个图形的画板允许降级为低清缩略图。
- 100 个画板的文档首屏只渲染视口内卡片，滚动时无明显空白闪烁。
- 关闭全屏的交互响应小于 100ms，PNG 编码不得阻塞关闭动画。

---

## 5. 权限参数接入方案（补充上一轮结论）

> 状态：✅ 已按方案 A 实施（阅读态挂只读 `CanvasBoard`）；方案 B 仅作为历史备选保留。

### 方案 A：阅读态也挂 `CanvasBoard`（已采用）

```tsx
<CanvasBoard
  data={initialData ?? []}
  permission={readOnly ? 'read' : 'edit'}
  showModeSwitch={!readOnly}
  onModeChange={(mode) => {
    // 外层文档如果是只读，不要接受内部升级
  }}
  imageUpload={uploadImage}
  onChange={(d) => onDataChangeRef.current(d.shapes)}
  onReady={(editor) => {
    editorRef.current = editor;
  }}
/>
```

效果：

- 外部 `read`：只能平移、缩放、点链接，不能选中/拖动/编辑；
- 外部 `edit`：可以在画板内部切"编辑/阅读"，切回编辑需要用户手动操作；
- 阅读态与编辑态统一走 `CanvasBoard`；卡片缩略图仍走 `DrawboardPreview`（这一块尚未统一）。

注意：

- `showModeSwitch` 的位置目前是 `position: fixed; top: 5px; left: 20px`，会被我们的全屏头遮住；接入时要把它纳入 `.body` 的重定位规则。
- 外部权限降级时库不会触发 `onModeChange`，宿主需要自己同步 UI 状态。
- `permission` 只是 UI 约束，不是安全边界。

### 方案 B：阅读态保持静态预览（轻量）

只把 `permission="edit"` 传给编辑态，阅读态继续静态图。优点是实现小；缺点是阅读体验弱、预览与编辑仍有两套渲染链路、上面的图片占位问题依旧存在。

---

## 6. draw.io 互通方案

### 6.1 项目现状

项目里已经有一个 draw.io 嵌入块：

- [DrawioEditor.tsx](../src/plugins/drawio/DrawioEditor.tsx) 通过 `https://embed.diagrams.net/?embed=1&proto=json...` 嵌入 iframe，`postMessage` 收发；
- 保存时拿 `xml`，并请求 `format: 'svg'` 生成预览；
- [Drawio.tsx](../src/plugins/drawio/Drawio.tsx) 把 `attrs.xml` 和 `attrs.content`（SVG data URL）存进文档；
- [svg-fit.ts](../src/plugins/drawio/svg-fit.ts) 已有 SVG data URL 编解码与按内容裁剪视口的工具。

这套能力可以复用，但**它不解析 draw.io XML**，也不是我们的 Shape 模型。画板要互通，需要新增适配层。

### 6.2 `.drawio` 文件格式要点

draw.io 文件本质是 XML，常见三种形态：

1. **未压缩 XML**（推荐作为我们的导出格式）

```xml
<mxfile host="myBookEditor" modified="..." agent="..." version="24.0.0" type="device">
  <diagram id="page-1" name="Page-1">
    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" page="1"
                  pageWidth="1169" pageHeight="827" background="#ffffff">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        <mxCell id="2" value="矩形" style="rounded=0;whiteSpace=wrap;html=1;"
                vertex="1" parent="1">
          <mxGeometry x="120" y="80" width="160" height="80" as="geometry"/>
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

2. **压缩 XML**：`<diagram>` 的文本是 `base64(deflateRaw(encodeURIComponent(xml)))`。导入时必须先解压再解析。
3. **可编辑 SVG / PNG**：`.drawio.svg` 在 `<svg>` 的 `content` 属性里塞压缩 XML；`.drawio.png` 在 PNG 的 `tEXt` 块里存 `mxfile`/`mxGraphModel`。可作为后续增强。

其他要点：

- 一个文件可以有多页 `<diagram>`。
- 样式是分号分隔的 `key=value` 字符串，例如 `rounded=1;fillColor=#dae8fc;strokeColor=#6c8ebf;html=1;`。
- 顶点用 `vertex="1"`，边用 `edge="1"`，边通过 `source` / `target` 引用 cell id。
- 坐标 `x/y` 是**未旋转包围盒的左上角**；我们 drawui 的 `x/y` 是图形中心，需要换算。
- 分组是父子 cell 关系，子 cell 几何坐标相对父级。

### 6.3 导出：drawui → `.drawio`

#### 可行性

**高**。所有基础图元都能映射到 mxGraph；复杂图元可以降级为图片或近似形状。建议定位为"可继续在 draw.io 中编辑的近似稿"，不承诺像素级一致。

#### 实现架构

```text
src/plugins/drawboard/io/drawio/
  ├─ export.ts        # Shape[] → .drawio XML
  ├─ import.ts        # .drawio XML → Shape[]
  ├─ style-map.ts     # drawui 样式 ↔ mxGraph style 字符串
  ├─ text.ts          # runs ↔ HTML label
  ├─ geometry.ts      # 中心坐标 ↔ 左上角坐标、分组坐标重基
  ├─ decompress.ts    # deflate-raw 解压（CompressionStream / fflate）
  └─ types.ts
```

导出流程：

1. `getShapes()` 取当前图形；
2. 过滤 `temporary` 图片：先上传拿永久 URL，或内嵌 dataURL；
3. 生成 cell id 映射（`shape.id` → `mxCell id`）；
4. 按 `groupId` 生成 group cell，子图形坐标重基；
5. 输出未压缩 `<mxfile>`；
6. 触发下载，文件名用画板标题。

#### 图元映射表（导出）

| drawui ShapeType                                                       | draw.io 对应                                     | 说明                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| `rectangle`                                                            | 默认矩形                                         | 无 `shape=`                                                |
| `rounded-rectangle`                                                    | `rounded=1`                                      | 可用 `arcSize` 控制圆角                                    |
| `circle` / `ellipse`                                                   | `ellipse`                                        | `circle` 需保持宽高相等                                    |
| `diamond`                                                              | `rhombus`                                        |                                                            |
| `triangle` / `right-triangle`                                          | `triangle`                                       | 直角三角用旋转/翻转近似                                    |
| `hexagon`                                                              | `shape=hexagon`                                  |                                                            |
| `parallelogram` / `trapezoid`                                          | `shape=parallelogram` / `shape=trapezoid`        |                                                            |
| `pentagon` / `octagon`                                                 | 多边形或 `shape=hexagon` 近似                    | draw.io 无完全同名时降级                                   |
| `star`                                                                 | `shape=star`                                     | 以实测为准，必要时用多边形                                 |
| `cylinder`                                                             | `shape=cylinder3`                                | 数据库圆柱                                                 |
| `cloud`                                                                | `shape=cloud`                                    |                                                            |
| `block-arrow-*`                                                        | `shape=singleArrow` / `shape=doubleArrow` + 旋转 | 上下箭头用 `direction` 或旋转                              |
| `cross`                                                                | `shape=cross`                                    | 无原生则多边形近似                                         |
| `speech-rect` / `speech-round`                                         | `shape=callout`                                  | 矩形气泡可能需近似                                         |
| `cube` / `cuboid`                                                      | `shape=cube`                                     |                                                            |
| `sector` / `pie` / `hollow-pie`                                        | `shape=pie`                                      | 角度属性需实测                                             |
| `delay`                                                                | `shape=delay`                                    |                                                            |
| `document`                                                             | `shape=document`                                 |                                                            |
| `predefined-process`                                                   | BPMN 形状或矩形 + 竖线近似                       | 降级                                                       |
| `stadium`                                                              | `rounded=1;arcSize=50`                           |                                                            |
| `chevron`                                                              | `shape=step`                                     |                                                            |
| `brace-left` / `brace-right`                                           | `shape=curlyBracket` + `flipH`                   | 以实测为准                                                 |
| `envelope`                                                             | `shape=message`                                  | 近似                                                       |
| `checkbox`                                                             | 矩形 + 文本近似                                  | draw.io 无同名基础图形                                     |
| `sticky-note`                                                          | `shape=note`                                     |                                                            |
| `triangular-pyramid` / `quadrangular-pyramid` / `sphere` / `ellipsoid` | 渐变 + 椭圆/多边形近似，或图片                   | 降级                                                       |
| `uml-class` / `uml-interface`                                          | draw.io UML 形状库，或矩形 + 分隔线              | 具体 style 以实际 draw.io 版本为准                         |
| `table`                                                                | HTML `<table>` label，或矩形组合                 | 合并单元格可保留显示，编辑体验有限                         |
| `mind-map`                                                             | 先按布局展开为节点 + 连线，或整图转图片          | 展开后可在 draw.io 编辑，但丢失折叠语义                    |
| `icon`                                                                 | 导出时渲染为 PNG dataURL，作为 `shape=image`     | draw.io 图标库与 drawui 图标目录不对应，通常转图片         |
| `image`                                                                | `shape=image;image=...;aspect=fixed`             | 优先永久 URL；临时图先转存                                 |
| `line` / `arrow`                                                       | `edge=1` + `mxGeometry`                          | 见下方连线映射                                             |
| `text`                                                                 | `text;html=1`                                    | 保留对齐、字体、颜色                                       |
| `draw`（自由笔迹）                                                     | 折线边或图片                                     | draw.io 的自由笔迹不是稳定的可编辑图元，建议折线或图片降级 |

#### 连线映射

| drawui                          | draw.io                                               |
| ------------------------------- | ----------------------------------------------------- |
| `source` / `target` 绑定        | `source` / `target` cell id                           |
| `ArrowBinding.normalizedAnchor` | `exitX/exitY` 或 `entryX/entryY`（0 到 1）            |
| `handle: top/bottom/left/right` | 0.5/0 等固定锚点                                      |
| `auto` 自动选边                 | 不导出固定锚点，交给 draw.io 自动路由                 |
| 折点数组                        | `<Array as="points"><mxPoint .../></Array>`           |
| 直线 / 折线 / 曲线              | `edgeStyle=none` / `orthogonalEdgeStyle` / `curved=1` |
| 虚线                            | `dashed=1`                                            |
| 箭头 `none/start/end/both`      | `startArrow` / `endArrow` 组合                        |
| `inheritance`                   | `endArrow=block`                                      |
| `aggregation` / `composition`   | `endArrow=diamond` / `diamond;endFill=1`              |
| `dependency` / `realization`    | 开放箭头 + `dashed=1`                                 |
| 端点圆点/竖杠                   | `endArrow=oval` / `endArrow=bar`                      |

自由端点（未绑定图形）：导出为 `edge=1` 且使用 `<mxPoint as="sourcePoint">` / `<mxPoint as="targetPoint">`，draw.io 支持渲染，但编辑时不会自动吸附。

#### 文本与富文本

- drawui 的 `shape.runs` 通过 `runsToHtml()` 转成 HTML，写入 `value` 并把 `html=1`。
- 对齐映射 `align`、`verticalAlign`、`spacing`。
- 粗体/斜体/下划线映射 `fontStyle` 位掩码：1 粗体、2 斜体、4 下划线。
- 高亮映射为 `<span style="background-color:...">`。
- 链接映射为 `<a href="...">`。
- 字体、字号、颜色分别映射 `fontFamily/fontSize/fontColor`。

#### 分组、锁定、旋转

- `groupId` 相同的图形生成一个 draw.io group cell，子 cell 的 `parent` 指向 group，几何坐标改为相对 group 左上角。
- `locked` → `locked=1`。
- 旋转 → `rotation`，翻转 → `flipH/flipV`（如果 drawui 模型有对应字段）。
- 层级顺序按数组顺序输出，draw.io 后出现的 cell 默认在上层。

#### 往返保真

draw.io 会重写 XML，普通自定义属性可能丢失。建议二选一：

1. **元数据页**：额外输出一个隐藏 `<diagram name="__drawui_meta__">`，里面放原始 `Shape[]` 的 gzip+base64；导入自己的文件时可无损还原。
2. **`UserObject` 属性**：把压缩后的原始 JSON 放进 `UserObject` 的自定义属性（draw.io 通常保留），但需要实测不同版本行为。

优先级：元数据页更稳，代价是文件里多一页。

#### 导出限制

- 字体度量不同，文本换行/自动高度可能变化。
- draw.io 会重新计算正交路由，折点可能偏移。
- 图标、3D 图元、自由笔迹、表格、思维导图只能近似。
- 临时图片必须先转永久存储，否则 draw.io 打开后图片丢失。
- 主题色/背景/网格不会完全一致。

### 6.4 导入：`.drawio` → drawui Shape

#### 可行性

**中高**。主流图形、文本、连线、分组可以映射；冷门样式需要降级。

#### 导入流程

```text
选择文件 / 拖入
  └─ 读取文本
       ├─ 未压缩 <mxfile>/<mxGraphModel> → 直接解析
       ├─ 压缩 <diagram> → atob → deflate-raw 解压 → decodeURIComponent → 解析
       └─ .drawio.svg → 读 content 属性 → 解压 → 解析
            └─ 选择页面（多页时）
                 └─ 构建 id → cell 映射
                      └─ 解析 parent 链，计算绝对坐标（分组重基）
                           └─ 解析 style 字符串 → ShapeStyle / ShapeType
                                └─ 解析 value HTML → htmlToRuns()
                                     └─ 解析 edge 的 source/target/锚点/折点
                                          └─ 生成 Shape[] → 校验 → setShapes()
                                               └─ 不支持项报告 + 降级
```

#### 关键映射

| draw.io                                                                            | drawui                                           |
| ---------------------------------------------------------------------------------- | ------------------------------------------------ |
| `mxGeometry x/y` 左上角                                                            | 中心坐标 `x = x + width/2`、`y = y + height/2`   |
| `width/height`                                                                     | 原样                                             |
| `rotation`                                                                         | 原样（注意旋转中心）                             |
| `style` 中的 `fillColor/strokeColor/strokeWidth/dashed/opacity`                    | `ShapeStyle` 对应字段                            |
| `rounded=1` + `arcSize`                                                            | `rounded-rectangle`                              |
| `ellipse` / `rhombus` / `triangle` / `hexagon` / `cylinder3` / `cloud` / `note` 等 | 对应 ShapeType                                   |
| `shape=image;image=...`                                                            | `image`（dataURL 直接可用；外链图片需考虑 CORS） |
| `text;html=1`                                                                      | `text` + `runs`                                  |
| `value` 中的 `<br>`、`&nbsp;`、实体                                                | 文本换行/空格规范化                              |
| `edge=1;source/target`                                                             | `arrow` + `ArrowBinding`                         |
| `exitX/exitY` / `entryX/entryY`                                                    | `normalizedAnchor` 或 `handle`                   |
| `<Array as="points">`                                                              | 连线折点                                         |
| `edgeStyle=orthogonalEdgeStyle`                                                    | 正交连线                                         |
| `curved=1`                                                                         | 曲线                                             |
| `endArrow=classic/block/open/diamond/oval`                                         | 对应箭头类型                                     |
| group cell 父子关系                                                                | `groupId`                                        |
| `locked=1`                                                                         | `locked: true`                                   |
| `parent` 为容器/swimlane                                                           | 先按容器矩形 + 子图形扁平化，或生成组            |
| 多页 `<diagram>`                                                                   | 让用户选择一页，或每页生成一个画板               |

#### 文本处理

- draw.io 的 `value` 在 `html=1` 时是 HTML 片段。先做白名单清洗（去掉 `script`、`iframe`、`on*` 事件、`foreignObject`），再交给 drawui core 的 `htmlToRuns()` 转富文本。
- 没有 `html=1` 时按纯文本处理，保留换行。
- 字体、字号、颜色、粗斜下划线映射到 `runs` 或图形级样式。
- 自动换行/自动高度与 draw.io 文本度量不同，可能出现轻微溢出，导入后统一做一次边界修正。

#### 不支持的项与降级策略

| 场景                   | 降级                                                  |
| ---------------------- | ----------------------------------------------------- |
| 冷门 mxGraph 形状      | 映射为最接近的基础图形，保留颜色和文本                |
| 复杂渐变/阴影/草图风格 | 取主色，丢弃渐变/阴影                                 |
| HTML 表格              | 转为 drawui `table`（能转则转），否则转为图片或文本块 |
| 自定义图片/图标        | 转为 `image`，外链图片提示可能跨域                    |
| 自由笔迹/大量折线      | 转为 `draw` 或多段 `line`                             |
| 旋转文本               | 允许近似或拍平为图片                                  |
| 无法解析的页面         | 跳过并在结果面板列出                                  |

#### 导入交互建议

1. 空画板提供"从 draw.io 导入"按钮；全屏头部也提供入口。
2. 支持把 `.drawio` 文件直接拖到画板上。
3. 多页文件弹窗选择页面。
4. 导入选项：
   - 保留分组；
   - 不支持的图形：近似 / 跳过 / 转为图片；
   - 是否把导入内容放在当前视口中心。
5. 导入完成后给出摘要：成功 N 个、降级 M 个、跳过 K 个，可展开明细。
6. 整个导入作为**一次撤销操作**，不要产生 N 条历史记录。

#### 快速通道（低保证真）

如果只想尽快上线：

- 用现有 draw.io iframe 加载 `.drawio`，让 draw.io 导出 SVG，然后把 SVG 作为**一个图片图形**插入画板。
- 优点：实现小、渲染一致；
- 缺点：不可编辑、无法拆成原生图形、依赖远程 `embed.diagrams.net`。

建议把它作为"导入失败/复杂文件"的兜底，而不是主路径。

### 6.5 安全与健壮性

- 限制文件大小（建议 10 到 20 MB）与解压后大小，防止 deflate 炸弹。
- 限制 cell 数量、分组递归深度、文本长度、图片 dataURL 大小。
- 浏览器 `DOMParser` 不执行脚本，但仍要清洗 HTML label，禁止事件属性和 `javascript:` 链接。
- 不解析外部实体；不请求 draw.io 里的外链资源，除非用户明确选择。
- 所有数值做有限性校验（`Number.isFinite`），复用 `isSaneShape` 过滤。
- 导入过程不直接改文档：先在内存生成 Shape[]，校验通过后一次性 `setShapes`；失败时保持原画板不变。

### 6.6 测试用例清单

建议建立 `.drawio` 测试集，覆盖：

1. 未压缩 XML：矩形、圆、菱形、文本、图片、基础连线。
2. 压缩 XML：与 1 等价的压缩版。
3. 连线：绑定两端、只绑一端、自由端点、折点、正交、曲线、虚线、各种箭头。
4. 分组：两层嵌套分组、容器 + 子图形。
5. 文本：HTML label、多行、粗斜下划线、颜色、高亮、链接、旋转。
6. 复杂图元：表格、UML 类、思维导图、便签、图标、3D 图元。
7. 多页文件。
8. 可编辑 SVG。
9. 异常文件：截断 XML、超大文件、压缩炸弹、空页面、循环 parent。
10. 往返测试：导出后重新导入，比较图形数量、类型、位置、样式；允许文本度量误差。

---

## 7. 建议路线图

| 优先级 | 内容                                                              | 状态 |
| ------ | ----------------------------------------------------------------- | ---- |
| P0     | 接 `imageUpload` + 历史临时图迁移                                 | ⬜   |
| P0     | Esc 在文字编辑层让位（当前只让位快捷键抽屉）                      | 🟡   |
| P0     | 远程加载不覆盖编辑数据 + 加载失败错误态/重试                      | ⬜   |
| P0     | 权限与阅读态（只读 `CanvasBoard`）                                | ✅   |
| P1     | 关闭按需截图（已修）；删除 `getBoundingClientRect`/死代码（未做） | 🟡   |
| P1     | 缩略图缓存 + IntersectionObserver 懒加载 + 请求去重               | ⬜   |
| P1     | drawio 导出 MVP：基础图形、文本、连线、图片、分组、未压缩 XML     | ⬜   |
| P1     | drawio 导入 MVP：未压缩 XML、基础图形、文本、连线、分组、降级报告 | ⬜   |
| P1     | Word 导出中的画板快照（PNG 嵌入）                                 | ⬜   |
| P2     | 压缩 XML、多页、可编辑 SVG/PNG、元数据往返                        | ⬜   |
| P2     | 版本历史、崩溃恢复、只读分享、图形级评论                          | ⬜   |
| P2     | 多页画板、图层、移动端、无障碍                                    | ⬜   |

---

## 8. 验收标准

### 权限

- [x] 文档只读时，画板无法通过鼠标、键盘、粘贴、拖放、双击、右键修改任何图形。
- [x] 文档可编辑时，画板内部可以切到阅读再切回编辑。
- [ ] 外部把权限从 edit 降为 read 时，正在编辑的内容先落盘再锁定。
- [ ] 外部权限变化时，宿主 UI 与实际画板状态一致。

### 数据

- [ ] 上传图片刷新后仍然存在。
- [ ] 编辑中刷新/崩溃后可以恢复最近一次快照。
- [ ] 页面关闭时，最后一次编辑不会因为异步请求被中断而丢失。
- [ ] 远程加载慢时，不会覆盖用户正在编辑的内容。
- [ ] 保存失败有明确提示，内容保留在文档内联数据中。

### 性能

- [ ] 100 个画板的文档首屏不渲染视口外缩略图。
- [x] 关闭全屏的响应不被 PNG 编码阻塞。
- [ ] 200 个图形以上的画板缩略图有降级策略，不出现长时间白屏。
- [ ] 切换页面时重复进入同一画板不重复请求文件。

### draw.io

- [ ] 导出的 `.drawio` 能在 diagrams.net 打开，基础图形位置/颜色/文本正确。
- [ ] 导入常见 `.drawio` 后图形可选中、拖动、编辑文字。
- [ ] 不支持的图形有明确清单，不会静默丢失。
- [ ] 导入失败不破坏原画板。
- [ ] 压缩 XML、多页文件、分组、连线锚点有对应测试。

### 导出

- [ ] Word 导出中的画板为 PNG 图片，或明确标注占位并有提示。
- [ ] 画板快照不阻塞主线程，大画板有超时/降级。
- [ ] 导出文件命名使用画板标题，而不是 `drawui`。

---

## 9. 关键参考

### 本项目

- 画板卡与数据流：[Drawboard.tsx](../src/plugins/drawboard/Drawboard.tsx)
- 全屏编辑器：[DrawboardEditor.tsx](../src/plugins/drawboard/DrawboardEditor.tsx)
- 静态预览：[DrawboardPreview.tsx](../src/plugins/drawboard/DrawboardPreview.tsx)
- 内容包围盒：[drawboard-fit.ts](../src/plugins/drawboard/drawboard-fit.ts)
- 媒体读写：[media.ts](../src/data/media.ts)
- 服务端存储：[drawboard.service.js](../server/services/drawboard.service.js)
- 已有 draw.io 嵌入：[Drawio.tsx](../src/plugins/drawio/Drawio.tsx)、[DrawioEditor.tsx](../src/plugins/drawio/DrawioEditor.tsx)、[svg-fit.ts](../src/plugins/drawio/svg-fit.ts)

### drawui 公开能力

- `EditorOptions.imageUpload`：不传则图片走本地临时 blob。
- `EditorOptions.permission` / `mode`：外部权限与初始模式。
- `Editor.setPermission` / `setMode` / `canEdit` / `isReadMode`。
- `CanvasBoardProps.permission` / `mode` / `defaultMode` / `onModeChange` / `showModeSwitch`。
- `Editor.exportToBlob` / `renderToCanvas` / `renderSVGString` / `getContentBounds`。
- `Editor.downloadImage` / `downloadJSON` / `importJSON` / `setShapes`。
- `collectTemporaryImageSrcs`、`runsToHtml`、`htmlToRuns`。

### draw.io

- 文件结构：`mxfile > diagram > mxGraphModel > root > mxCell`。
- 顶点 `vertex=1`，边 `edge=1`，样式为 `key=value;` 串。
- 压缩格式：`base64(deflateRaw(encodeURIComponent(xml)))`。
- 多页文件、可编辑 SVG/PNG 作为后续增强。

---

## 10. 决策点

在开始实现前，需要确认：

1. **阅读态方案**：✅ 已选方案 A——阅读态挂只读 `CanvasBoard`；卡片缩略图继续用静态 PNG。
2. **权限定位**：暂按 UI 约束处理（`permission` 只是 UI 层），服务端只读校验未做。
3. **drawio 导出保真目标**：⬜ 只求"能在 draw.io 打开并继续编辑"，还是要求往返无损（需要元数据页）。
4. **导入降级策略**：⬜ 不支持的图形默认近似、跳过，还是转为图片。
5. **是否需要多页画板**：⬜ 这会影响 drawio 多页文件的导入模型。
6. **是否引入解压依赖**：⬜ 优先用浏览器 `DecompressionStream('deflate-raw')`，旧浏览器再引入 `fflate`。
7. **画板快照是否本期做**：⬜ Word 导出目前把画板降级为占位文字；若要做成图片，需要先实现离屏渲染快照。

以上确认后再进入实现，避免在不明确的目标下做出错误的兼容层。
