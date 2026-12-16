// 导出共用工具单测：文件名清洗、纯文本提取是 Word / Markdown 两条导出链都依赖的底线逻辑。
import { describe, expect, it } from 'vitest';
import { BlockElementType } from '@/enums';
import { blockText, sanitizeFileName } from './export-shared';

describe('sanitizeFileName', () => {
  it('Windows 非法字符统一替换成下划线', () => {
    const out = sanitizeFileName('a/b:c*?"<>|d');
    expect(out).not.toMatch(/[\\/:*?"<>|]/);
    expect(out.startsWith('a_b_c')).toBe(true);
    expect(out.endsWith('d')).toBe(true);
  });

  it('空文件名回退到默认值', () => {
    expect(sanitizeFileName('   ')).toBe('未命名文档');
  });

  it('超长文件名截断到 80 字符', () => {
    expect(sanitizeFileName('好'.repeat(120))).toHaveLength(80);
  });
});

describe('blockText', () => {
  it('递归拼接子节点的文本', () => {
    const node = {
      type: BlockElementType.CODE_BLOCK,
      children: [
        { type: BlockElementType.CODE_LINE, children: [{ text: '第一行' }] },
        { type: BlockElementType.CODE_LINE, children: [{ text: '第二行' }] },
      ],
    };
    expect(blockText(node)).toBe('第一行第二行');
  });

  it('清掉代码块内部用来占位的零宽字符', () => {
    const node = {
      type: BlockElementType.CODE_LINE,
      children: [{ text: 'const a = 1;\u200B' }],
    };
    expect(blockText(node)).toBe('const a = 1;');
  });

  it('非节点输入返回空串', () => {
    expect(blockText(null)).toBe('');
    expect(blockText(undefined)).toBe('');
  });
});
