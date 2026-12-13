// 文档导入接口：只做参数转发，业务在 import.service.js
import * as importService from '../services/import.service.js';

/** POST /api/import/docx：请求体为 .docx 原始字节 */
export async function docx(req, res, next) {
  try {
    res.json({ ok: true, ...(await importService.convertDocxToHtml(req.body)) });
  } catch (err) {
    next(err);
  }
}
