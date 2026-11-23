// 纯文本 Markdown 粘贴解析。
// 只做「识别 + 转 HTML」，HTML → 编辑器块复用 withPasteConversion 里的 htmlToBlocks，
// 这样表格/列表/代码块/图片的外链本地化等行为和富文本粘贴完全一致。
// marked 体积不小，这里用动态 import，未粘贴 Markdown 时不会进入编辑器 chunk。

/** 判断一段纯文本是否值得按 Markdown 解析：宁可漏转，也不要把普通文本或代码误转 */
export function looksLikeMarkdown(text: string): boolean {
  const src = text.replace(/\r\n?/g, '\n').trim();
  if (!src) return false;

  const lines = src.split('\n');
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  // 整段都是单级 # 注释的代码（shell / Python 片段）不按 Markdown 处理；
  // 出现多级标题（# / ## / ###）时视为 Markdown 标题层级——
  // 否则只粘贴一段连续的标题（例如文档开头 H1~H6）会被误判成代码。
  if (nonEmpty.length >= 2 && nonEmpty.every((l) => l.startsWith('#'))) {
    const levels = new Set(nonEmpty.map((l) => /^(#{1,6})\s/.exec(l)?.[1].length).filter(Boolean));
    if (levels.size <= 1) return false;
  }

  const blockSignals = [
    /^(?:```|~~~)/m, // 围栏代码块
    /^#{1,6}\s+\S/m, // 标题
    /^\s*(?:[-*+]|\d+[.)])\s+\S/m, // 列表
    /^>\s?\S/m, // 引用
    /^\s*\|?\s*:?-{3,}:?\s*\|/m, // 表格分隔行
    /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/m, // 分割线
    /!\[[^\]]*\]\([^)\s]+/, // 图片
  ].filter((re) => re.test(src)).length;

  const inlineSignals = [
    /\[[^\]\n]+\]\([^)\s]+\)/, // 链接
    /(\*\*|__)[^\s*_][\s\S]*?\1/, // 粗体
    /`[^`\n]+`/, // 行内代码
    /~~[^~\n]+~~/, // 删除线
  ].filter((re) => re.test(src)).length;

  if (blockSignals > 0) return true;
  // 只有行内标记时要求至少两种且是多行，避免把普通句子里的单个星号/反引号当格式
  return inlineSignals >= 2 && src.includes('\n');
}

/** Markdown → HTML（GFM：表格、任务列表、删除线、自动链接） */
export async function markdownToHtml(markdown: string): Promise<string> {
  const { marked } = await import('marked');
  const html = marked.parse(markdown, { gfm: true, breaks: false, async: false });
  return typeof html === 'string' ? html : await html;
}
