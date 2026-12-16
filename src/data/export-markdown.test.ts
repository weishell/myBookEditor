// Markdown 导出单测
//
// 重点验证「导入 → 导出 → 再导入」这条往返链依赖的硬约定：
// front matter 形态、大标题补齐、列表/表格/代码围栏的写法，以及行内格式不误伤正文。
import { describe, expect, it } from 'vitest';
import { BlockElementType } from '@/enums';
import { buildArticleMarkdown } from './export-markdown';

const title = (text: string) => ({
  type: BlockElementType.HEADING_TITLE,
  id: 'title',
  attrs: {},
  children: [{ text }],
});

const paragraph = (text: string, attrs: Record<string, unknown> = {}) => ({
  type: BlockElementType.PARAGRAPH,
  id: 'p',
  attrs,
  children: [{ text }],
});

describe('buildArticleMarkdown', () => {
  it('输出 front matter + 大标题 + 正文', () => {
    const md = buildArticleMarkdown({ title: '你好', summary: '摘要' }, [
      title('你好'),
      paragraph('正文'),
    ]);
    expect(md).toContain('---\ntitle: 你好\nsummary: 摘要\n---');
    expect(md).toContain('# 你好');
    expect(md).toContain('正文');
  });

  it('summary 含冒号时用引号包起来，保证 front matter 可被解析', () => {
    const md = buildArticleMarkdown({ title: 't', summary: '前情: 后续' }, [title('t')]);
    expect(md).toContain('summary: "前情: 后续"');
  });

  it('正文没有 heading-title 时补一个 H1，避免导入侧取不到标题', () => {
    const md = buildArticleMarkdown({ title: '补标题' }, [paragraph('只有正文')]);
    expect(md).toContain('# 补标题');
  });

  it('代码块围栏比内容里最长的反引号多一个', () => {
    const md = buildArticleMarkdown({ title: 't' }, [
      title('t'),
      {
        type: BlockElementType.CODE_BLOCK,
        id: 'code',
        attrs: { language: 'ts' },
        children: [
          {
            type: BlockElementType.CODE_LINE,
            id: 'line-1',
            children: [{ text: 'const s = ```' }],
          },
        ],
      },
    ]);
    expect(md).toContain('````ts');
    expect(md).toContain('const s = ```');
  });

  it('表格第一行作为表头，并补分隔行', () => {
    // 真实结构里单元格内部包着段落，不是裸文本节点
    const cell = (id: string, text: string) => ({
      type: BlockElementType.TABLE_CELL,
      id,
      children: [{ type: BlockElementType.PARAGRAPH, id: `${id}-p`, children: [{ text }] }],
    });
    const md = buildArticleMarkdown({ title: 't' }, [
      title('t'),
      {
        type: BlockElementType.TABLE,
        id: 'table',
        attrs: {},
        children: [
          {
            type: BlockElementType.TABLE_ROW,
            id: 'r1',
            children: [cell('c1', 'A'), cell('c2', 'B')],
          },
          {
            type: BlockElementType.TABLE_ROW,
            id: 'r2',
            children: [cell('c3', '1'), cell('c4', '2')],
          },
        ],
      },
    ]);
    expect(md).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |');
  });

  it('任务列表按 checked 输出 [x] / [ ]', () => {
    const md = buildArticleMarkdown({ title: 't' }, [
      title('t'),
      {
        type: BlockElementType.TODO_LIST,
        id: 't1',
        attrs: { checked: true },
        children: [{ text: '已完成' }],
      },
      {
        type: BlockElementType.TODO_LIST,
        id: 't2',
        attrs: { checked: false },
        children: [{ text: '未完成' }],
      },
    ]);
    expect(md).toContain('- [x] 已完成');
    expect(md).toContain('- [ ] 未完成');
  });

  it('行内加粗会把首尾空白挪到标记外面（CommonMark 要求）', () => {
    const md = buildArticleMarkdown({ title: 't' }, [
      title('t'),
      {
        type: BlockElementType.PARAGRAPH,
        id: 'p',
        attrs: {},
        children: [{ text: ' 粗体 ', bold: true }],
      },
    ]);
    expect(md).toContain(' **粗体** ');
  });

  it('段落以 # / - 开头时转义，避免被当成标题或列表', () => {
    const md = buildArticleMarkdown({ title: 't' }, [
      title('t'),
      paragraph('# 不是标题'),
      paragraph('- 不是列表'),
    ]);
    expect(md).toContain('\\# 不是标题');
    expect(md).toContain('\\- 不是列表');
  });

  it('lilist 有序列表按 list_id 各自连续编号', () => {
    const ol = (text: string) => paragraph(text, { lilist: { list_type: 'ol', list_id: 'L1' } });
    const md = buildArticleMarkdown({ title: 't' }, [title('t'), ol('第一'), ol('第二')]);
    expect(md).toContain('1. 第一');
    expect(md).toContain('2. 第二');
  });

  it('无法还原的富插件降级成占位文字而不是丢内容', () => {
    const md = buildArticleMarkdown({ title: 't' }, [
      title('t'),
      { type: BlockElementType.CHART, id: 'chart', attrs: {}, children: [{ text: '' }] },
    ]);
    expect(md).toContain('[图表]');
  });

  it('图片地址里的空格会被编码，alt 文本转义', () => {
    const md = buildArticleMarkdown({ title: 't' }, [
      title('t'),
      {
        type: BlockElementType.IMAGE_BLOCK,
        id: 'img',
        attrs: { url: '/media/images/a b.png', name: '截图' },
        children: [{ text: '' }],
      },
    ]);
    expect(md).toContain('![截图](/media/images/a%20b.png)');
  });
});
