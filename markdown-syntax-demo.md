# Markdown 语法全量示例

> 用途：一份可直接导入 / 粘贴到编辑器里验证转换效果的 Markdown 样例。
> 覆盖：段落、H1–H6、代码块、行内代码、图片、链接，以及 CommonMark / GFM 的常见语法。
> 图片使用在线占位地址，需要联网才能显示。

## 1. 标题 Heading（H1–H6）

上面的一级标题就是 H1。下面是 H2–H6 的层级示例（H1 全文档只出现一次，符合常见文档规范）。

### 1.1 三级标题 H3

#### 1.1.1 四级标题 H4

##### 1.1.1.1 五级标题 H5

###### 1.1.1.1.1 六级标题 H6

H6 之后没有 H7；再细分应改用加粗段落或编号列表。

## 2. 正常段落与换行

这是一段普通正文。段落之间用一个空行分隔。连续的中文文本会自动换行，不需要在行尾手动断行。英文段落同理：The quick brown fox jumps over the lazy dog. Markdown keeps the source readable while the renderer handles line wrapping.

这是第二段，用来验证「空行分段」是否被正确识别为两个独立段落。段落里可以混合 **加粗**、_斜体_、`行内代码` 和 [链接](https://example.com)。

**软换行（同一段落内换行）**：第一行  
第二行（上一行行尾有两个空格，渲染为 `<br>`）。

**反斜杠换行**：第一行\
第二行（行尾使用反斜杠，同样渲染为换行）。

## 3. 强调与行内格式

- **加粗**：`**加粗**` 或 `__加粗__`
- _斜体_：`*斜体*` 或 `_斜体_`
- _**加粗并斜体**_：`***加粗并斜体***`
- ~~删除线~~：`~~删除线~~`（GFM）
- `行内代码`：用反引号包裹，适合写 `npm run dev` 这类命令
- 行内代码里包含反引号：用双反引号包裹，写成 `` `code` `` 即可
- 转义字符：\*这不是斜体\*、\`这不是代码\`、\_这不是斜体\_
- 特殊符号：&amp; &lt; &gt; &copy; &nbsp;（HTML 实体）
- 组合格式：**加粗里的 _斜体_ 和 `代码`**，以及 ~~删除线里的 **加粗**~~
- 上标下标（HTML）：H<sub>2</sub>O、x<sup>2</sup> + y<sup>2</sup> = z<sup>2</sup>
- 键盘按键（HTML）：<kbd>Ctrl</kbd> + <kbd>B</kbd>

## 4. 列表

### 4.1 无序列表

- 第一项
- 第二项
  - 嵌套项（两个空格或一个 Tab 缩进）
  - 另一个嵌套项
    - 三级嵌套
- 第三项

### 4.2 有序列表

1. 第一步：准备环境
2. 第二步：安装依赖
3. 第三步：启动服务
   1. 前端：`npm run dev`
   2. 后端：`node server/index.js`
4. 第四步：验证

从指定数字开始：

3. 从 3 开始编号
4. 下一项是 4
5. 再下一项是 5

### 4.3 任务列表（GFM）

- [x] 已完成的任务
- [ ] 未完成的任务
- [ ] 嵌套任务
  - [x] 子任务已完成
  - [ ] 子任务未完成

### 4.4 松散列表与紧凑列表

紧凑列表（项之间没有空行）：

- 苹果
- 香蕉
- 橙子

松散列表（项之间有空行，渲染时每项会变成段落）：

- 第一段内容

- 第二段内容

- 第三段内容

## 5. 引用

> 这是一段引用文字。
> 引用可以有多行，渲染时会合并到一个引用块里。

> 引用里也可以嵌套其他语法：
>
> - 列表项一
> - 列表项二
>
> ```js
> console.log('引用里的代码块');
> ```
>
> > 二级嵌套引用。

## 6. 代码

### 6.1 行内代码

配置文件位于 `config/app.json`，修改后执行 `npm run build` 重新构建。行内代码中的 `**星号**` 不会被解析为加粗。

### 6.2 围栏代码块（带语言标记）

JavaScript：

```js
// 计算斐波那契数列
function fib(n) {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}

console.log([1, 2, 3, 4, 5].map((n) => fib(n)));
```

TypeScript：

```ts
interface Article {
  id: string;
  title: string;
  tags: string[];
}

const article: Article = {
  id: 'a-001',
  title: '示例文章',
  tags: ['markdown', 'editor'],
};
```

Python：

```python
def greet(name: str) -> str:
    return f"Hello, {name}!"


print(greet("Markdown"))
```

CSS：

```css
.article {
  max-width: 720px;
  margin: 0 auto;
  line-height: 1.8;
  font-family:
    system-ui,
    -apple-system,
    sans-serif;
}
```

Bash / Shell：

```bash
# 安装依赖并启动开发服务
npm install
npm run dev
```

JSON：

```json
{
  "name": "my-book-editor",
  "private": true,
  "scripts": {
    "dev": "node scripts/dev.mjs",
    "build": "vite build"
  }
}
```

SQL：

```sql
SELECT id, title, updated_at
FROM articles
WHERE tags LIKE '%markdown%'
ORDER BY updated_at DESC
LIMIT 10;
```

无语言标记的代码块（不做语法高亮）：

```text
纯文本代码块
不做任何语法高亮
```

### 6.3 代码块里包含三反引号

外层使用四个反引号包裹，内层就可以正常显示三反引号：

````md
```js
console.log('嵌套的代码块');
```
````

### 6.4 缩进式代码块（旧写法，CommonMark 仍支持）

    // 每行开头缩进四个空格
    function legacy() {
      return 'indented code block';
    }

## 7. 链接

- 行内链接：[Example 官网](https://example.com)
- 带标题的链接：[悬停看提示](https://example.com 'Example 标题')
- 自动链接：<https://example.com>
- 邮箱链接：<mailto:hello@example.com>
- 裸 URL（GFM 自动识别）：https://example.com
- 相对路径链接：[项目内的本文件](./markdown-syntax-demo.md)
- 锚点链接：[跳到代码章节](#6-代码)
- 引用式链接：[引用式链接][ref-1] 和 [另一条引用式链接][ref-2]
- 链接里包代码：[`npm` 官网](https://www.npmjs.com/)

[ref-1]: https://example.com '引用式链接标题'
[ref-2]: https://developer.mozilla.org

## 8. 图片

普通图片（带替代文本和标题）：

![山水插画](https://trae-api-cn.mchost.guru/api/ide/v1/tool_text_to_image?prompt=Chinese%20ink%20wash%20painting%20of%20misty%20mountains%20and%20a%20quiet%20river%2C%20minimal%2C%20elegant&image_size=landscape_16_9 '中国水墨山水')

引用式图片：

![水墨风景][img-1]

[img-1]: https://trae-api-cn.mchost.guru/api/ide/v1/tool_text_to_image?prompt=minimal%20Chinese%20landscape%20painting%2C%20misty%20mountains%2C%20soft%20light&image_size=landscape_16_9

点击图片跳转（图片包在链接里）：

[![点击查看大图](https://trae-api-cn.mchost.guru/api/ide/v1/tool_text_to_image?prompt=paper%20texture%20background%20with%20subtle%20ink%20brush%20strokes&image_size=square)](https://example.com)

行内小图标（HTML，控制尺寸）：

<img src="https://trae-api-cn.mchost.guru/api/ide/v1/tool_text_to_image?prompt=small%20flat%20icon%20of%20an%20open%20book%2C%20white%20background&image_size=square" alt="小图标" width="48" height="48" />

## 9. 表格

| 语法     | 说明            | 支持情况       |
| -------- | --------------- | -------------- |
| 标题     | `#` 到 `######` | 全部支持       |
| 表格     | GFM 扩展        | 支持           |
| 任务列表 | GFM 扩展        | 支持           |
| 脚注     | GFM 扩展        | 部分渲染器支持 |

列对齐：

| 左对齐       | 居中对齐 |   右对齐 |
| :----------- | :------: | -------: |
| 文本         |   文本   |     文本 |
| 长一点的内容 |   居中   | 1,234.56 |
| `code`       | **粗体** | ~~删除~~ |

表格里的转义竖线：

| 写法   | 渲染         |
| ------ | ------------ |
| `\|`   | 竖线         |
| `<br>` | 单元格内换行 |

## 10. 分割线

三种写法效果一致：

---

---

---

## 11. 脚注（GFM）

Markdown 支持脚注引用[^note1]，也支持多条脚注[^note2]。

[^note1]: 这是第一条脚注的内容。

[^note2]: 这是第二条脚注，可以包含 **加粗** 和 `行内代码`。

## 12. 数学公式（扩展）

行内公式：质能方程 $E = mc^2$，圆的面积 $S = \pi r^2$。

独立公式块：

$$
\int_{-\infty}^{+\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

$$
\begin{aligned}
a^2 + b^2 &= c^2 \\
\sin^2\theta + \cos^2\theta &= 1
\end{aligned}
$$

> 注意：公式渲染依赖 KaTeX / MathJax 等扩展，并非所有 Markdown 渲染器都支持。

## 13. HTML 内嵌

HTML 段落与换行：

<div>
  <p>直接内嵌的 HTML 块，部分严格模式渲染器会原样输出或过滤。</p>
</div>

折叠面板：

<details>
  <summary>点击展开更多内容</summary>

这里是折叠区域，可以放段落、列表，甚至代码。

- 折叠项一
- 折叠项二

</details>

注释（不会渲染）：

<!-- 这是一段 HTML 注释，渲染后不可见 -->

## 14. 常见兼容性说明

| 语法                                           | 标准来源   | 备注                     |
| ---------------------------------------------- | ---------- | ------------------------ |
| 标题 / 段落 / 列表 / 引用 / 代码 / 链接 / 图片 | CommonMark | 基础语法，兼容性最好     |
| 删除线 `~~text~~`                              | GFM        | 多数编辑器支持           |
| 任务列表 `- [x]`                               | GFM        | 部分渲染器显示为普通列表 |
| 表格、脚注、自动链接                           | GFM        | 需开启扩展               |
| 数学公式 `$...$` / `$$...$$`                   | 扩展       | 非标准语法               |
| 高亮 `==text==`                                | 扩展       | 非标准，多数渲染器不识别 |
| Emoji 短码 `:smile:`                           | 扩展       | 需 Emoji 插件            |
| Front Matter（`---` 包裹的 YAML）              | 扩展       | 常见于静态站点生成器     |

Front Matter 示例（要放在文件最顶部才会生效，这里仅作代码展示）：

```yaml
---
title: Markdown 语法示例
author: myBookEditor
tags: [markdown, demo]
date: 2026-11-20
---
```

## 15. 编辑器扩展块（非标准 Markdown）

以下内容属于本项目编辑器的扩展块，普通 Markdown 渲染器只会当作普通段落或纯文本：

- 提示块（Callout / 高亮框）
- 待办清单（与 GFM 任务列表互转）
- 图表、流程图、画板、时间轴、日历
- 行内评论与 @文档 引用
- 内嵌网页（Embed）
- 分栏布局与表格合并单元格

## 16. 综合段落示例

最后放一段混合内容，验证解析顺序：普通文字 + **加粗** + _斜体_ + `行内代码` + [链接](https://example.com) + 公式 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ + ~~删除线~~。

1. 列表与代码混排：
   ```ts
   const list = ['a', 'b', 'c'];
   ```
2. 列表与引用混排：
   > 引用出现在有序列表内部。
3. 列表与图片混排：

   ![列表内的图片](https://trae-api-cn.mchost.guru/api/ide/v1/tool_text_to_image?prompt=minimal%20mountain%20silhouette%20at%20dusk%2C%20flat%20illustration&image_size=landscape_4_3)

---

_文档结束。_
