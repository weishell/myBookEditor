// 文档导入：Word(.docx) → 语义化 HTML，交给前端的 htmlToBlocks 转成编辑器块
//
// 为什么放服务端：
//   1. mammoth 依赖 jszip / xmldom，放前端会进业务包体，而导入是低频操作；
//   2. 图片直接在服务端落盘，HTML 里只留 /media/... 相对路径，不需要 base64 往返。
// 只承诺「文本 + 图片 + 简单表格」的还原，字体/颜色/版式/公式/文本框等一律忽略。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { IMAGES_DIR } from '../config.js';
import { badRequest, tooLarge } from '../utils/http-error.js';

/** 导入图片单独放目录，方便维护页把「无引用资源」和用户上传区分开 */
const IMPORTED_DIR = path.join(IMAGES_DIR, 'imported');
/** 单个 docx 上限：正常文档远小于这个值，超过基本是误传或压缩炸弹 */
const MAX_DOCX_BYTES = 15 * 1024 * 1024;
/** 单篇文档里所有图片解压后的总大小上限 */
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

const EXT_BY_CONTENT_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
};

/** 浏览器无法直接显示的 Word 图片（EMF/WMF/TIFF 等）：用一张说明图占位，避免裂图 */
const UNSUPPORTED_IMAGE_PLACEHOLDER =
  'data:image/svg+xml;base64,' +
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160">
      <rect width="100%" height="100%" fill="#f3f4f6"/>
      <text x="50%" y="50%" font-size="16" fill="#9ca3af" text-anchor="middle" dominant-baseline="middle">图片格式不受支持（Word 矢量图/图表）</text>
    </svg>`,
  ).toString('base64');

/**
 * 中文版 Word 的标题样式名是「标题 1」而不是 Heading 1，mammoth 的默认映射匹配不到。
 * 这里把常见的本地化样式名补上，保证标题层级不丢。
 */
const STYLE_MAP = [
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='标题'] => h1:fresh",
  "p[style-name='副标题'] => p:fresh",
  ...[1, 2, 3, 4, 5, 6].flatMap((n) => [
    `p[style-name='标题 ${n}'] => h${n}:fresh`,
    `p[style-name='标题${n}'] => h${n}:fresh`,
  ]),
];

function assertDocx(buffer) {
  if (!buffer?.length) throw badRequest('空文件');
  if (buffer.length > MAX_DOCX_BYTES) throw tooLarge('Word 文件不能超过 15MB');
  // docx 本质是 zip：以 PK 开头。先挡掉 .doc / 改后缀的文件，避免 mammoth 抛底层错误
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw badRequest('不是有效的 .docx 文件，请另存为 Word 文档（.docx）后再导入');
  }
}

/** 图片落盘：按内容哈希命名，同一张图重复导入时天然去重 */
function saveImage(data, contentType) {
  const ext = EXT_BY_CONTENT_TYPE[contentType];
  if (!ext) return null;

  fs.mkdirSync(IMPORTED_DIR, { recursive: true });
  const hash = crypto.createHash('sha1').update(data).digest('hex').slice(0, 16);
  const fileName = `word-${hash}${ext}`;
  const filePath = path.join(IMPORTED_DIR, fileName);
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, data);
  return `/media/images/imported/${fileName}`;
}

/**
 * 把 docx 转成 HTML
 * @param {Buffer} buffer 原始文件字节
 * @returns {Promise<{ html: string, messages: string[] }>}
 */
export async function convertDocxToHtml(buffer) {
  assertDocx(buffer);

  let totalImageBytes = 0;
  const result = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: STYLE_MAP,
      convertImage: mammoth.images.imgElement(async (image) => {
        const data = await image.read();
        totalImageBytes += data.length;
        if (totalImageBytes > MAX_IMAGE_BYTES) throw tooLarge('文档内图片总大小超过 40MB');

        const src = saveImage(data, image.contentType);
        // 不支持的格式不静默丢掉：插一张占位图，用户能看出这里原来有内容
        return src ? { src } : { src: UNSUPPORTED_IMAGE_PLACEHOLDER, alt: '图片格式不受支持' };
      }),
    },
  );

  const html = String(result.value || '').trim();
  if (!html) throw badRequest('Word 文档里没有可导入的文本内容');

  return {
    html,
    messages: (result.messages || []).map((m) => m.message).slice(0, 20),
  };
}
