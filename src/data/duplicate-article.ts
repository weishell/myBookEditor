// 复制文章副本
//
// 画板块只存 attrs.src，指向可变的 data/media/drawboards/*.json。
// 直接共用同一个 src 会导致：编辑副本画板时覆盖原文章的画板数据。
// 所以复制文章时必须把每个画板文件也复制一份，并改写副本节点里的 src。
import type { Descendant } from 'slate';
import { BlockElementType } from '@/enums';
import { createArticle, loadArticle } from './bootstrap';
import { copyDrawboard } from './media';
import type { ArticleIndex } from './types';

/** 标题加副本后缀；连续复制时递增，避免出现一长串「（副本）」 */
function nextCopyTitle(title: string): string {
  const matched = title.match(/（副本(?: (\d+))?）$/);
  if (!matched) return `${title}（副本）`;
  const next = matched[1] ? Number(matched[1]) + 1 : 2;
  return `${title.replace(/（副本(?: \d+)?）$/, '')}（副本 ${next}）`;
}

/** 复制正文里所有画板文件，返回改写后的新内容 */
async function cloneDrawboards(nodes: Descendant[]): Promise<void> {
  for (const node of nodes) {
    if (!('children' in node) || !Array.isArray(node.children)) continue;

    if (node.type === BlockElementType.DRAWBOARD) {
      const attrs = (node as { attrs?: Record<string, unknown> }).attrs;
      const src = attrs?.src;
      if (typeof src === 'string' && src) {
        const copied = await copyDrawboard(src);
        (node as { attrs?: Record<string, unknown> }).attrs = { ...attrs, src: copied };
      }
    }

    await cloneDrawboards(node.children as Descendant[]);
  }
}

/** 复制一篇文章：元数据、正文、画板文件都独立，之后修改副本不影响原文 */
export async function duplicateArticle(id: string): Promise<ArticleIndex> {
  const source = await loadArticle(id);
  const content = structuredClone(source.content) as Descendant[];
  await cloneDrawboards(content);

  return createArticle({
    title: nextCopyTitle(source.title),
    summary: source.summary,
    categoryId: source.category,
    tagIds: source.tags,
    content,
  });
}
