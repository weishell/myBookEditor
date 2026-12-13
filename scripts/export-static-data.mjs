// 构建前导出静态数据：把 data/ 下的「文件真相」变成浏览器可直接读的 JSON
// 线上（Netlify）没有后端进程，只能读静态文件；本地开发则走 Express API 读同一批文件。
//
// 导出策略：
// - 全量：清空产物目录逐篇重写（首次构建 / 产物缺失 / FORCE_FULL_EXPORT=1）
// - 增量：读取上次构建留下的 .manifest.json，按 (size, mtime) 判断源文件是否变化，
//   没变的文章直接复用上次的索引项——不读、不解析、不重写
//
// 产物结构：
//   public/data/meta.json              分类 + 标签
//   public/data/articles.json          列表索引（不含正文）
//   public/data/articles/<id>.json     单篇（索引 + 正文），详情页按需取
//   public/data/.manifest.json         上次构建的指纹，供下次增量比对（浏览器不会请求）
//   public/media/<kind>/...            图片/附件/视频（存在才拷贝）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const ARTICLES_DIR = path.join(DATA_DIR, 'articles');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const OUT_DIR = path.join(ROOT, 'public', 'data');
const OUT_ARTICLES = path.join(OUT_DIR, 'articles');
const OUT_MEDIA = path.join(ROOT, 'public', 'media');
const OUT_INDEX = path.join(OUT_DIR, 'articles.json');
const OUT_META = path.join(OUT_DIR, 'meta.json');
const OUT_MANIFEST = path.join(OUT_DIR, '.manifest.json');

/** 指纹格式版本：字段结构变了就递增，旧 manifest 自动作废、退回全量 */
const MANIFEST_VERSION = 2;
/** FORCE_FULL_EXPORT=1 强制全量导出（排查增量问题时用） */
const FORCE_FULL = process.env.FORCE_FULL_EXPORT === '1';

const readText = (file) => fs.readFileSync(file, 'utf8');
const readJson = (file) => JSON.parse(readText(file));

function statSafe(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

/** 只在内容变化时写，避免没必要的 mtime 抖动和磁盘写入 */
function writeIfChanged(file, text) {
  try {
    if (fs.existsSync(file) && readText(file) === text) return false;
  } catch {
    /* 读失败就照常重写 */
  }
  fs.writeFileSync(file, text);
  return true;
}

/** 列表项：正文不进索引 */
const toIndex = (article) => ({
  id: article.id,
  title: article.title,
  summary: article.summary ?? '',
  category: article.categoryId ?? '',
  tags: Array.isArray(article.tagIds) ? article.tagIds : [],
  date: String(article.createdAt ?? '').slice(0, 10),
  createdAt: article.createdAt,
  reads: Number(article.reads ?? 0),
  updatedAt: article.updatedAt,
});

/**
 * 读取上次构建的指纹。任何一项不满足就走全量：
 * - 强制全量 / 没有 manifest / 版本不匹配 / 关键产物缺失
 * 这样即使产物被清空（比如 Netlify 每次全新 clone），也不会误判成“全都跳过”。
 */
function loadManifest() {
  if (FORCE_FULL) return null;
  if (!fs.existsSync(OUT_MANIFEST)) return null;
  if (!fs.existsSync(OUT_ARTICLES) || !fs.existsSync(OUT_INDEX)) return null;
  try {
    const manifest = readJson(OUT_MANIFEST);
    if (manifest?.version !== MANIFEST_VERSION || !manifest.articles) return null;
    return manifest;
  } catch {
    return null;
  }
}

/**
 * 同步媒体目录：
 * - 源里没有媒体 → 删掉产物，避免线上留着已删除的图片
 * - full=true 时先整体清空，再按文件复制
 * - 其余情况按 (size, mtime) 只复制新增/变化的文件，并删除源里已不存在的
 */
function syncMedia(prev = {}, full = false) {
  const hasSource =
    fs.existsSync(MEDIA_DIR) &&
    fs
      .readdirSync(MEDIA_DIR, { withFileTypes: true })
      .some((d) => d.isDirectory() && fs.readdirSync(path.join(MEDIA_DIR, d.name)).length > 0);

  if (!hasSource) {
    if (fs.existsSync(OUT_MEDIA)) {
      try {
        fs.rmSync(OUT_MEDIA, { recursive: true, force: true });
      } catch {
        /* 清不掉也不影响导出 */
      }
    }
    return {};
  }

  if (full && fs.existsSync(OUT_MEDIA)) {
    try {
      fs.rmSync(OUT_MEDIA, { recursive: true, force: true });
    } catch {
      /* 同上 */
    }
  }
  fs.mkdirSync(OUT_MEDIA, { recursive: true });

  const next = {};
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, relPath);
        continue;
      }
      const st = statSafe(abs);
      if (!st) continue;
      next[relPath] = { size: st.size, mtimeMs: st.mtimeMs };
      const out = path.join(OUT_MEDIA, relPath);
      const prevEntry = prev[relPath];
      if (prevEntry && prevEntry.size === st.size && prevEntry.mtimeMs === st.mtimeMs) {
        if (fs.existsSync(out)) continue;
      }
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.copyFileSync(abs, out);
    }
  };
  walk(MEDIA_DIR, '');

  // 源里已删除的媒体，产物也要删，否则线上还能访问到
  for (const relPath of Object.keys(prev)) {
    if (next[relPath]) continue;
    try {
      fs.unlinkSync(path.join(OUT_MEDIA, relPath));
    } catch {
      /* 已经不存在就忽略 */
    }
  }
  return next;
}

/** 全量导出：清空产物目录，逐篇重写 */
function exportAll(files, meta) {
  try {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  } catch (err) {
    console.warn(`⚠️  旧产物清理失败（不影响导出）：${err.message}`);
  }
  fs.mkdirSync(OUT_ARTICLES, { recursive: true });

  const index = [];
  const entries = {};
  let drafts = 0;

  for (const file of files) {
    const id = path.basename(file, '.json');
    const source = path.join(ARTICLES_DIR, file);
    try {
      const article = { ...readJson(source), id };
      // 只导出已发布的文档：草稿不该出现在公开站点上
      if ((article.status ?? 'published') !== 'published') {
        drafts += 1;
        continue;
      }
      const item = toIndex(article);
      index.push(item);
      fs.writeFileSync(
        path.join(OUT_ARTICLES, `${id}.json`),
        JSON.stringify({ ...item, content: Array.isArray(article.content) ? article.content : [] }),
      );
      const st = statSafe(source);
      entries[id] = { size: st?.size ?? 0, mtimeMs: st?.mtimeMs ?? 0, item };
    } catch (err) {
      console.warn(`跳过坏文件 ${file}：${err.message}`);
    }
  }

  index.sort((a, b) => (a.date < b.date ? 1 : -1));
  fs.writeFileSync(OUT_INDEX, JSON.stringify(index));
  fs.writeFileSync(OUT_META, JSON.stringify(meta));
  const media = syncMedia({}, true);
  fs.writeFileSync(
    OUT_MANIFEST,
    JSON.stringify({ version: MANIFEST_VERSION, articles: entries, media }),
  );

  const draftsText = drafts ? `，跳过草稿 ${drafts} 篇` : '';
  console.log(`✅ 全量导出 ${index.length} 篇${draftsText} → public/data/`);
}

/**
 * 增量导出：只处理源文件发生变化（size/mtime 变了或产物缺失）的文章。
 * 未变化的文章直接复用 manifest 里上次的索引项，不读文件、不解析、不写盘。
 */
function exportIncremental(files, meta, prev) {
  fs.mkdirSync(OUT_ARTICLES, { recursive: true });

  const index = [];
  const entries = {};
  let written = 0;
  let reused = 0;
  let cleaned = 0;
  let drafts = 0;

  for (const file of files) {
    const id = path.basename(file, '.json');
    const source = path.join(ARTICLES_DIR, file);
    const outFile = path.join(OUT_ARTICLES, `${id}.json`);
    const st = statSafe(source);
    if (!st) continue;

    const prevEntry = prev.articles?.[id];
    // 指纹一致 + 产物还在 → 直接复用（这是“没改的不重写”的关键路径）
    if (
      prevEntry &&
      prevEntry.size === st.size &&
      prevEntry.mtimeMs === st.mtimeMs &&
      fs.existsSync(outFile)
    ) {
      index.push(prevEntry.item);
      entries[id] = prevEntry;
      reused += 1;
      continue;
    }

    // 源文件变化（或产物缺失）：重新解析这一篇
    let article;
    try {
      article = { ...readJson(source), id };
    } catch (err) {
      console.warn(`跳过坏文件 ${file}：${err.message}`);
      continue;
    }

    // 草稿不导出，旧产物交给下面的清理步骤删掉
    if ((article.status ?? 'published') !== 'published') {
      drafts += 1;
      continue;
    }

    const item = toIndex(article);
    const text = JSON.stringify({
      ...item,
      content: Array.isArray(article.content) ? article.content : [],
    });
    if (writeIfChanged(outFile, text)) written += 1;
    else reused += 1;
    index.push(item);
    entries[id] = { size: st.size, mtimeMs: st.mtimeMs, item };
  }

  // 产物清理：只保留仍在导出的文章。覆盖三种情况：
  // 源文件被删除、文章改成草稿、源文件解析失败
  for (const name of fs.readdirSync(OUT_ARTICLES)) {
    if (!name.endsWith('.json')) continue;
    const id = path.basename(name, '.json');
    if (entries[id]) continue;
    try {
      fs.unlinkSync(path.join(OUT_ARTICLES, name));
      cleaned += 1;
    } catch {
      /* 已经被别的进程删掉就忽略 */
    }
  }

  index.sort((a, b) => (a.date < b.date ? 1 : -1));
  writeIfChanged(OUT_INDEX, JSON.stringify(index));
  writeIfChanged(OUT_META, JSON.stringify(meta));
  const media = syncMedia(prev.media ?? {}, false);
  writeIfChanged(
    OUT_MANIFEST,
    JSON.stringify({ version: MANIFEST_VERSION, articles: entries, media }),
  );

  const draftsText = drafts ? `，草稿 ${drafts} 篇` : '';
  console.log(
    `✅ 增量导出：更新 ${written} 篇，复用 ${reused} 篇${draftsText}，清理 ${cleaned} 个产物 → public/data/`,
  );
}

const metaFile = path.join(DATA_DIR, 'meta.json');
if (!fs.existsSync(metaFile)) {
  console.warn('⚠️  没有 data/meta.json，跳过静态数据导出（线上将回退到内置示例数据）');
  process.exit(0);
}

const meta = readJson(metaFile);
const files = fs.existsSync(ARTICLES_DIR)
  ? fs.readdirSync(ARTICLES_DIR).filter((f) => f.endsWith('.json') && !f.endsWith('.tmp'))
  : [];

if (files.length === 0) {
  console.warn('⚠️  data/articles 为空，跳过静态数据导出');
  process.exit(0);
}

const prev = loadManifest();
if (prev) exportIncremental(files, meta, prev);
else exportAll(files, meta);
