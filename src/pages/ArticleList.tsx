import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Pagination } from 'antd';
import {
  ARTICLE_PAGE_SIZE,
  getAllArticles,
  getArticlesByCategory,
  getArticlesByTag,
  getCategory,
  getTag,
} from '@/data/articles';
import { canWrite } from '@/data/store';
import { detectImportKind, importDocumentFile } from '@/data/import-document';
import ArticleRow from './ArticleRow';
import NotFound from './NotFound';
import styles from './ArticleList.module.less';

interface ListMeta {
  title: string;
  subtitle: string;
  color: string;
  icon: string;
}

export default function ArticleList({ kind }: { kind: 'category' | 'tag' | 'all' }) {
  const { name = '' } = useParams();
  const [page, setPage] = useState(1);
  const writable = canWrite();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  // 导入成功后数据层是原地更新的，useMemo 没有依赖变化不会重算，这里手动加一版
  const [listVersion, setListVersion] = useState(0);
  const [importStatus, setImportStatus] = useState<{
    text: string;
    articleId?: string;
    error?: boolean;
  } | null>(null);

  const articles = useMemo(() => {
    // listVersion 只是强制重算的版本号（数据层原地更新，数组引用不变）
    void listVersion;
    return kind === 'category'
      ? getArticlesByCategory(name)
      : kind === 'tag'
        ? getArticlesByTag(name)
        : getAllArticles();
  }, [kind, name, listVersion]);

  const meta: ListMeta = useMemo(() => {
    if (kind === 'category') {
      const c = getCategory(name);
      return c
        ? { title: c.name, subtitle: c.desc, color: c.color, icon: c.icon }
        : { title: '', subtitle: '', color: '', icon: '' };
    }
    if (kind === 'tag') {
      const t = getTag(name);
      return t
        ? { title: t.name, subtitle: `# ${t.name}`, color: t.color, icon: '#' }
        : { title: '', subtitle: '', color: '', icon: '' };
    }
    return {
      title: '全部文章',
      subtitle: '浏览全部文章',
      color: 'var(--theme-primary)',
      icon: '📚',
    };
  }, [kind, name]);

  if (kind !== 'all' && !meta.title) return <NotFound />;

  const total = articles.length;
  const pageSize = ARTICLE_PAGE_SIZE;
  const start = (page - 1) * pageSize;
  const pageArticles = articles.slice(start, start + pageSize);

  const handlePageChange = (p: number) => {
    setPage(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** 导入一篇 .md / .docx：转换、图片落盘、新建文章都在这里完成 */
  const handleImportFile = async (file: File | undefined) => {
    if (!file || importing) return;
    if (!detectImportKind(file)) {
      setImportStatus({ text: '仅支持 .md、.markdown、.docx 文件', error: true });
      return;
    }

    setImporting(true);
    setImportStatus({ text: `正在导入「${file.name}」…` });
    try {
      const result = await importDocumentFile(file);
      const notes = result.notes.length ? `；${result.notes.join('；')}` : '';
      setImportStatus({
        text: `已导入「${result.article.title}」：${result.blocks} 个内容块、${result.images.total} 张图片${notes}`,
        articleId: result.article.id,
      });
      setPage(1);
      setListVersion((v) => v + 1);
    } catch (err) {
      setImportStatus({
        text: `导入失败：${err instanceof Error ? err.message : String(err)}`,
        error: true,
      });
    } finally {
      setImporting(false);
    }
  };

  const draggingFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const handleDragEnter = (e: DragEvent) => {
    if (!writable || !draggingFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  };

  const handleDragOver = (e: DragEvent) => {
    if (!writable || !draggingFiles(e)) return;
    // 不 preventDefault 的话浏览器会直接打开文件，drop 事件也不会触发
    e.preventDefault();
  };

  const handleDragLeave = () => {
    if (!writable) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  };

  const handleDrop = (e: DragEvent) => {
    if (!writable) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    void handleImportFile(e.dataTransfer?.files?.[0]);
  };

  return (
    <div
      className={styles.page}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className={styles.crumb}>
        <Link to="/">首页</Link>
        <span className={styles.crumbSep}>/</span>
        <span style={{ color: meta.color }}>
          {kind === 'category'
            ? `分类 · ${meta.title}`
            : kind === 'tag'
              ? `标签 · ${meta.title}`
              : meta.title}
        </span>
      </div>

      <header className={styles.header}>
        <div className={styles.headerIcon} style={{ background: meta.color }}>
          {meta.icon}
        </div>
        <div>
          <h1 className={styles.title}>{meta.title}</h1>
          <p className={styles.subtitle}>
            {meta.subtitle} · 共 {total} 篇，每页 {pageSize} 篇
          </p>
        </div>
        {writable && (
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.importBtn}
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
            >
              {importing ? '导入中…' : '导入文档'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.docx"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleImportFile(file);
              }}
            />
          </div>
        )}
      </header>

      {importStatus && (
        <div
          className={importStatus.error ? styles.importError : styles.importStatus}
          role="status"
          aria-live="polite"
        >
          {importStatus.text}
          {importStatus.articleId && (
            <Link className={styles.importLink} to={`/article/${importStatus.articleId}`}>
              打开文档 →
            </Link>
          )}
        </div>
      )}

      {pageArticles.length === 0 ? (
        <div className={styles.empty}>{kind === 'all' ? '还没有文章' : '该分类下暂时没有文章'}</div>
      ) : (
        <>
          <div className={styles.list}>
            {pageArticles.map((a) => (
              <ArticleRow key={a.id} article={a} />
            ))}
          </div>
          {total > pageSize && (
            <div className={styles.pager}>
              <Pagination
                current={page}
                total={total}
                pageSize={pageSize}
                onChange={handlePageChange}
                showSizeChanger={false}
                showTotal={(t) => `共 ${t} 篇`}
              />
            </div>
          )}
        </>
      )}

      {dragActive && (
        <div className={styles.dropOverlay}>
          <div className={styles.dropCard}>松开鼠标导入 .md / .docx</div>
        </div>
      )}
    </div>
  );
}
