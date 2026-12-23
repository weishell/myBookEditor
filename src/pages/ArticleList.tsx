import { useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Modal, Pagination } from 'antd';
import AntdThemeBridge from '@/components/AntdThemeBridge';
import type { Descendant } from 'slate';
import {
  ARTICLE_PAGE_SIZE,
  getAllArticles,
  getArticlesByCategory,
  getArticlesByTag,
  getCategory,
  getTag,
  type ArticleIndex,
} from '@/data/articles';
import { loadArticleContent, saveArticleContent } from '@/data/bootstrap';
import { canWrite, getDataVersion, subscribeData } from '@/data/store';
import { detectImportKind, importDocumentFile } from '@/data/import-document';
import { repairDocument, type RepairIssue } from '@/data/repair-document';
import { duplicateArticle } from '@/data/duplicate-article';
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
  // 订阅数据层版本号：新建/导入/复制后 setDataState 会自增，列表随之重算
  const dataVersion = useSyncExternalStore(subscribeData, getDataVersion);
  const [importStatus, setImportStatus] = useState<{
    text: string;
    articleId?: string;
    error?: boolean;
  } | null>(null);
  // 修复流程：先只读检查，确认后才写库
  const [repairingId, setRepairingId] = useState<string | null>(null);
  const [repairSaving, setRepairSaving] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [repairTarget, setRepairTarget] = useState<{
    article: ArticleIndex;
    issues: RepairIssue[];
    content: Descendant[];
  } | null>(null);

  const articles = useMemo(() => {
    // dataVersion 只是订阅用的版本号：数据层原地更新时靠它触发重算
    void dataVersion;
    return kind === 'category'
      ? getArticlesByCategory(name)
      : kind === 'tag'
        ? getArticlesByTag(name)
        : getAllArticles();
  }, [kind, name, dataVersion]);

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
    } catch (err) {
      setImportStatus({
        text: `导入失败：${err instanceof Error ? err.message : String(err)}`,
        error: true,
      });
    } finally {
      setImporting(false);
    }
  };

  /** 第一步：只读检查，不写库；健康就提示，有问题才弹二次确认 */
  const handleRepairCheck = async (article: ArticleIndex) => {
    if (repairingId || repairSaving) return;
    setRepairingId(article.id);
    setActionNotice(null);
    try {
      const content = await loadArticleContent(article.id);
      const result = repairDocument(content);
      if (!result.issues.length) {
        setActionNotice({ text: `「${article.title}」未发现结构异常` });
        return;
      }
      setRepairTarget({ article, issues: result.issues, content: result.content });
    } catch (err) {
      setActionNotice({
        text: `检查失败：${err instanceof Error ? err.message : String(err)}`,
        error: true,
      });
    } finally {
      setRepairingId(null);
    }
  };

  /** 第二步：用户确认后才保存修复结果 */
  const handleRepairConfirm = async () => {
    if (!repairTarget || repairSaving) return;
    setRepairSaving(true);
    try {
      await saveArticleContent(repairTarget.article.id, repairTarget.content);
      setActionNotice({
        text: `已修复「${repairTarget.article.title}」的 ${repairTarget.issues.length} 处结构问题`,
      });
      setRepairTarget(null);
    } catch (err) {
      setActionNotice({
        text: `修复保存失败：${err instanceof Error ? err.message : String(err)}`,
        error: true,
      });
    } finally {
      setRepairSaving(false);
    }
  };

  /** 复制副本：正文和画板文件都会独立复制，用作手动备份 */
  const handleDuplicate = async (article: ArticleIndex) => {
    if (duplicatingId) return;
    setDuplicatingId(article.id);
    setActionNotice(null);
    try {
      const copy = await duplicateArticle(article.id);
      setActionNotice({ text: `已创建副本「${copy.title}」` });
    } catch (err) {
      setActionNotice({
        text: `复制失败：${err instanceof Error ? err.message : String(err)}`,
        error: true,
      });
    } finally {
      setDuplicatingId(null);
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
    <AntdThemeBridge>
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

        {actionNotice && (
          <div
            className={actionNotice.error ? styles.importError : styles.importStatus}
            role="status"
            aria-live="polite"
          >
            {actionNotice.text}
          </div>
        )}

        {pageArticles.length === 0 ? (
          <div className={styles.empty}>
            {kind === 'all' ? '还没有文章' : '该分类下暂时没有文章'}
          </div>
        ) : (
          <>
            <div className={styles.list}>
              {pageArticles.map((a) => (
                <ArticleRow
                  key={a.id}
                  article={a}
                  onRepair={writable ? (article) => void handleRepairCheck(article) : undefined}
                  repairing={repairingId === a.id}
                  onDuplicate={writable ? (article) => void handleDuplicate(article) : undefined}
                  duplicating={duplicatingId === a.id}
                />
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

        <Modal
          open={!!repairTarget}
          title="修复这篇文档？"
          okText="修复并保存"
          cancelText="取消"
          confirmLoading={repairSaving}
          onOk={handleRepairConfirm}
          onCancel={() => {
            if (!repairSaving) setRepairTarget(null);
          }}
        >
          {repairTarget && (
            <>
              <p>
                检测到「{repairTarget.article.title}」有 {repairTarget.issues.length}{' '}
                处结构问题，修复后会直接保存到服务器：
              </p>
              <ul className={styles.repairIssues}>
                {repairTarget.issues.slice(0, 8).map((issue, index) => (
                  <li key={`${issue.path}-${index}`}>
                    <strong>{issue.path}</strong>：{issue.problem}（{issue.fix}）
                  </li>
                ))}
              </ul>
              {repairTarget.issues.length > 8 && (
                <p className={styles.repairMore}>还有 {repairTarget.issues.length - 8} 处未列出…</p>
              )}
              <p className={styles.repairWarning}>
                修复只能补空节点。如果原文文字已经不在数据里，无法恢复，建议先确认是否有备份。
              </p>
            </>
          )}
        </Modal>
      </div>
    </AntdThemeBridge>
  );
}
