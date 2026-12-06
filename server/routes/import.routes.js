// 文档导入路由：/api/import
import { Router } from 'express';
import * as controller from '../controllers/import.controller.js';
import { rawBody } from '../middlewares/raw-body.js';

const router = Router();

// Word 转换：请求体为文件字节，文件名不影响转换（标题从文档内容里取）
router.post('/docx', rawBody, controller.docx);

export default router;
