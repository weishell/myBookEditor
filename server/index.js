// 后端入口：初始化目录 → 打开索引库 → 从 JSON 文件重建索引 → 启动 HTTP
// 数据分层：正文 data/articles/*.json（真相）、分类标签 data/meta.json（真相）、
//           database/mybook.db（纯索引缓存，删了会自动重建）
import fs from 'node:fs';
import {
  ARTICLES_DIR,
  COVERS_DIR,
  DB_FILE,
  FILES_DIR,
  HOST,
  IMAGES_DIR,
  PORT,
  TRASH_DIR,
  VIDEOS_DIR,
} from './config.js';
import { getDb, closeDb, dbFileInfo } from './db/index.js';
import { rebuildIndex } from './db/rebuild.js';
import { purgeExpiredTrash } from './services/trash.service.js';
import { createApp } from './app.js';

for (const dir of [ARTICLES_DIR, TRASH_DIR, IMAGES_DIR, FILES_DIR, VIDEOS_DIR, COVERS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

getDb();
const rebuilt = rebuildIndex();
console.log(
  `📚 索引重建完成：${rebuilt.articles} 篇 / ${rebuilt.categories} 分类 / ${rebuilt.tags} 标签`,
);
console.log(`   正文目录：${ARTICLES_DIR}`);
console.log(`   索引缓存：${DB_FILE}（${dbFileInfo().sizeBytes} 字节，可随时删除重建）`);

// 回收站超期文件在启动时先清一遍，避免长期不打开回收站时无限增长
purgeExpiredTrash();

const app = createApp();
// 默认只监听 127.0.0.1：本机开发足够，且不会被局域网其它设备无鉴权访问
const server = app.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`🚀 API 已启动：http://${shown}:${PORT}/api/health（监听 ${HOST}）`);
});

const shutdown = (signal) => {
  console.log(`\n${signal} 收到，正在关闭…`);
  server.close(() => {
    closeDb();
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
