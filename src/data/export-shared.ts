// 导出（Word / Markdown）共用的小工具
//
// 两份导出器关心的数据结构一样、输出形态不同，所以遍历逻辑各写各的没问题；
// 但「哪些块只能占位」「节点里的文字怎么取」「文件名怎么清洗」「Blob 怎么下载」
// 完全一致，放在这里避免改一处漏一处。
import { BlockElementType } from '@/enums';

/** 无法在 Word / Markdown 里还原的富插件，统一输出占位文字 */
export const EXPORT_PLACEHOLDER_LABELS: Partial<Record<string, string>> = {
  [BlockElementType.DRAWBOARD]: '画板',
  [BlockElementType.DRAWIO]: '流程图',
  [BlockElementType.CHART]: '图表',
  [BlockElementType.FORMULA]: '公式',
  [BlockElementType.FILE_BLOCK]: '附件',
  [BlockElementType.VIDEO_BLOCK]: '视频',
  [BlockElementType.EMBED]: '嵌入内容',
  [BlockElementType.COUNTDOWN]: '倒计时',
  [BlockElementType.CALENDAR]: '日历',
  [BlockElementType.TIMELINE]: '时间轴',
};

/**
 * 递归取节点纯文本。
 * 顺带去掉编辑器内部用的零宽字符：代码块每行末尾都有，导出时必须清掉，
 * 否则会混进 Word / Markdown 里肉眼不可见。
 */
export function blockText(node: any): string {
  if (typeof node?.text === 'string') return node.text.replace(/\u200B/g, '');
  if (Array.isArray(node?.children)) return node.children.map(blockText).join('');
  return '';
}

/** 清洗文件名：去掉 Windows 非法字符，并限制长度 */
export function sanitizeFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (safe || '未命名文档').slice(0, 80);
}

/** 触发浏览器下载一个 Blob，并在稍后释放临时 URL */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
