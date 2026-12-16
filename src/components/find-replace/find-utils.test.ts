// 查找 / 替换纯逻辑单测
//
// 这里刻意不构造真实 Slate editor：find-utils 只读 editor.children，
// 用普通对象就能覆盖「哪些 block 参与查找」「区间怎么生成」这两条核心规则。
import { describe, expect, it } from 'vitest';
import type { Editor, NodeEntry } from 'slate';
import { BlockElementType } from '@/enums';
import { collectMatches, searchDecorate } from './find-utils';

/** 造一个只带 children 的假编辑器（find-utils 不会碰其它字段） */
const fakeEditor = (children: unknown[]): Editor => ({ children }) as unknown as Editor;

const paragraph = (text: string) => ({
  type: BlockElementType.PARAGRAPH,
  id: 'p',
  attrs: {},
  children: [{ text }],
});

describe('collectMatches', () => {
  it('大小写不敏感，命中文本保留原文大小写', () => {
    const matches = collectMatches(fakeEditor([paragraph('Hello hello')]), 'hello');
    expect(matches).toHaveLength(2);
    expect(matches.map((m) => m.text)).toEqual(['Hello', 'hello']);
    expect(matches.map((m) => m.offset)).toEqual([0, 6]);
  });

  it('跳过大标题以外的非文本块（代码块里的同名词不算）', () => {
    const editor = fakeEditor([
      paragraph('hello'),
      {
        type: BlockElementType.CODE_BLOCK,
        id: 'code',
        attrs: {},
        children: [{ type: BlockElementType.CODE_LINE, children: [{ text: 'hello' }] }],
      },
    ]);
    const matches = collectMatches(editor, 'hello');
    expect(matches).toHaveLength(1);
    // 只命中第一个段落，路径是 [段落索引, 叶子索引]
    expect(matches[0].path).toEqual([0, 0]);
  });

  it('容器类块（分栏）里的文本能继续下钻找到', () => {
    const editor = fakeEditor([
      {
        type: BlockElementType.COLUMN_GROUP,
        id: 'g',
        attrs: {},
        children: [
          {
            type: BlockElementType.COLUMN,
            id: 'c',
            attrs: {},
            children: [paragraph('分栏里的关键词')],
          },
        ],
      },
    ]);
    const matches = collectMatches(editor, '关键词');
    expect(matches).toHaveLength(1);
    expect(matches[0].path).toEqual([0, 0, 0, 0]);
  });

  it('同一叶子里重复的词按顺序全部收集，且不重叠', () => {
    const matches = collectMatches(fakeEditor([paragraph('aaaa')]), 'aa');
    expect(matches.map((m) => m.offset)).toEqual([0, 2]);
  });

  it('空白查询 / 空正文都返回空数组', () => {
    expect(collectMatches(fakeEditor([paragraph('hello')]), '   ')).toEqual([]);
    expect(collectMatches(fakeEditor([paragraph('hello')]), '')).toEqual([]);
    expect(collectMatches(fakeEditor([]), 'hello')).toEqual([]);
  });

  it('中文关键词同样按字符长度匹配', () => {
    const matches = collectMatches(fakeEditor([paragraph('文档编辑器很好用')]), '编辑器');
    expect(matches).toHaveLength(1);
    expect(matches[0].length).toBe(3);
    expect(matches[0].offset).toBe(2);
  });
});

describe('searchDecorate', () => {
  const matches = [
    { path: [0, 0], offset: 0, length: 5, text: 'hello' },
    { path: [1, 0], offset: 2, length: 5, text: 'hello' },
  ];

  it('只在命中叶子的直接父块上生成装饰区间', () => {
    const parentEntry: NodeEntry = [{} as never, [0]];
    expect(searchDecorate(matches, -1, parentEntry)).toHaveLength(1);
    // 叶子自身、祖父级都不会重复装饰
    expect(searchDecorate(matches, -1, [{} as never, [0, 0]])).toHaveLength(0);
    expect(searchDecorate(matches, -1, [{} as never, []])).toHaveLength(0);
  });

  it('当前项打 searchCurrent，其余打 searchHighlight', () => {
    const [first] = searchDecorate(matches, 0, [{} as never, [0]]);
    const [second] = searchDecorate(matches, 0, [{} as never, [1]]);
    expect(first).toMatchObject({ searchCurrent: true });
    expect(second).toMatchObject({ searchHighlight: true });
    expect(first.anchor).toEqual({ path: [0, 0], offset: 0 });
    expect(first.focus).toEqual({ path: [0, 0], offset: 5 });
  });

  it('没有匹配时返回空数组', () => {
    expect(searchDecorate([], 0, [{} as never, [0]])).toEqual([]);
  });
});
