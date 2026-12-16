// 文档结构检查与修复单测
//
// repairDocument 是「读取侧兜底 + 列表页修复按钮」的唯一实现，
// 这里覆盖的每条规则都对应 roadmap §4.2 里「坏掉会让渲染炸」的一类数据。
import { describe, expect, it } from 'vitest';
import { BlockElementType } from '@/enums';
import { repairDocument } from './repair-document';

const headingTitle = (text = '标题') => ({
  type: BlockElementType.HEADING_TITLE,
  id: 'title-1',
  attrs: {},
  children: [{ text }],
});

describe('repairDocument', () => {
  it('健康文档原样返回（同一个数组引用、零 issue）', () => {
    const healthy = [
      headingTitle(),
      { type: BlockElementType.PARAGRAPH, id: 'p-1', children: [{ text: '正文' }] },
    ];
    const result = repairDocument(healthy);
    expect(result.issues).toEqual([]);
    expect(result.content).toBe(healthy);
  });

  it('未修改的子树保持引用不变（结构共享）', () => {
    const paragraph = {
      type: BlockElementType.PARAGRAPH,
      id: 'p-1',
      children: [{ text: '健康段落' }],
    };
    const broken = { type: BlockElementType.PARAGRAPH, id: 'p-2', children: [] };
    const result = repairDocument([paragraph, broken]);

    expect(result.issues).toHaveLength(1);
    // 只有坏块被替换，好块还是原来那个对象
    expect(result.content[0]).toBe(paragraph);
    expect(result.content[1]).not.toBe(broken);
  });

  it('正文不是数组时替换成一个空段落', () => {
    const result = repairDocument(null);
    expect(result.issues).toHaveLength(1);
    expect(result.content).toHaveLength(1);
    const [only] = result.content as any[];
    expect(only.type).toBe(BlockElementType.PARAGRAPH);
    expect(only.children).toEqual([{ text: '' }]);
    expect(typeof only.id).toBe('string');
  });

  it('children 为空 / 缺失都会补上最小合法子节点', () => {
    const result = repairDocument([
      { type: BlockElementType.PARAGRAPH, id: 'a', children: [] },
      { type: BlockElementType.PARAGRAPH, id: 'b' },
    ]);
    expect(result.issues).toHaveLength(2);
    for (const node of result.content as any[]) {
      expect(node.children).toEqual([{ text: '' }]);
    }
  });

  it('id 缺失或重复都会重新生成，且全篇唯一', () => {
    const result = repairDocument([
      { type: BlockElementType.PARAGRAPH, id: 'dup', children: [{ text: 'A' }] },
      { type: BlockElementType.PARAGRAPH, id: 'dup', children: [{ text: 'B' }] },
      { type: BlockElementType.PARAGRAPH, children: [{ text: 'C' }] },
    ]);
    const ids = (result.content as any[]).map((n) => n.id);
    expect(new Set(ids).size).toBe(3);
    expect(result.issues.filter((i) => i.problem.includes('id'))).toHaveLength(2);
  });

  it('标题级别会被夹到 1..6，非法值回落 1', () => {
    const result = repairDocument([
      { type: BlockElementType.HEADING, id: 'h1', attrs: { level: 9 }, children: [{ text: '高' }] },
      { type: BlockElementType.HEADING, id: 'h2', attrs: { level: 0 }, children: [{ text: '低' }] },
      {
        type: BlockElementType.HEADING,
        id: 'h3',
        attrs: { level: 'abc' },
        children: [{ text: '非法' }],
      },
    ]);
    const levels = (result.content as any[]).map((n) => n.attrs.level);
    expect(levels).toEqual([6, 1, 1]);
  });

  it('顶层文本节点会被包成段落', () => {
    const result = repairDocument([{ text: '散落的文字' }]);
    const [wrapped] = result.content as any[];
    expect(wrapped.type).toBe(BlockElementType.PARAGRAPH);
    expect(wrapped.children).toEqual([{ text: '散落的文字' }]);
  });

  it('表格缺 children 时生成「行 → 格 → 段落」的最小结构', () => {
    const result = repairDocument([
      { type: BlockElementType.TABLE, id: 'table-1', attrs: {}, children: [] },
    ]);
    const [table] = result.content as any[];
    const [row] = table.children;
    expect(row.type).toBe(BlockElementType.TABLE_ROW);
    const [cell] = row.children;
    expect(cell.type).toBe(BlockElementType.TABLE_CELL);
    expect(cell.children[0].type).toBe(BlockElementType.PARAGRAPH);
  });

  it('文本节点的 text 不是字符串时转成字符串', () => {
    const result = repairDocument([
      { type: BlockElementType.PARAGRAPH, id: 'p', children: [{ text: 123 }] },
    ]);
    const [paragraph] = result.content as any[];
    expect(paragraph.children).toEqual([{ text: '123' }]);
  });

  it('缺少 type 但有文本的节点会保留原文', () => {
    const result = repairDocument([{ id: 'x', children: [{ text: '别丢我' }] }]);
    const [converted] = result.content as any[];
    expect(converted.type).toBe(BlockElementType.PARAGRAPH);
    expect(converted.children).toEqual([{ text: '别丢我' }]);
  });
});
