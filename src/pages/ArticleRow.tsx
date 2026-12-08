import { Link } from 'react-router-dom';
import { getCategory, getTag, type ArticleIndex } from '@/data/articles';
import styles from './ArticleRow.module.less';

export default function ArticleRow({
  article,
  snippet,
  onRepair,
  repairing,
  onDuplicate,
  duplicating,
}: {
  article: ArticleIndex;
  /** 全文搜索命中的正文片段，有就显示在摘要下方 */
  snippet?: string;
  /** 列表页的「修复」入口；不传则不显示 */
  onRepair?: (article: ArticleIndex) => void;
  repairing?: boolean;
  /** 列表页的「复制副本」入口；不传则不显示 */
  onDuplicate?: (article: ArticleIndex) => void;
  duplicating?: boolean;
}) {
  const cat = getCategory(article.category);

  return (
    <div className={styles.rowWrap}>
      <Link to={`/article/${article.id}`} className={styles.row}>
        <div className={styles.rowTitle}>{article.title}</div>
        <div className={styles.rowSummary}>{article.summary}</div>
        {snippet && <div className={styles.rowSnippet}>{snippet}</div>}
        <div
          className={`${styles.rowMeta} ${onRepair || onDuplicate ? styles.rowMetaWithAction : ''}`}
        >
          {cat && (
            <span className={styles.catBadge} style={{ color: cat.color }}>
              <span className={styles.catDot} style={{ background: cat.color }} />
              {cat.name}
            </span>
          )}
          {article.tags.map((t) => {
            const tag = getTag(t);
            return tag ? (
              <span key={t} className={styles.tagChip}>
                # {tag.name}
              </span>
            ) : null;
          })}
          <span className={styles.rowDate}>{article.date}</span>
          <span className={styles.rowReads}>{article.reads} 次阅读</span>
        </div>
      </Link>

      {(onRepair || onDuplicate) && (
        <div className={styles.rowActions}>
          {onDuplicate && (
            <button
              type="button"
              className={styles.actionBtn}
              disabled={duplicating}
              onClick={() => onDuplicate(article)}
            >
              {duplicating ? '复制中…' : '复制'}
            </button>
          )}
          {onRepair && (
            <button
              type="button"
              className={styles.actionBtn}
              disabled={repairing}
              onClick={() => onRepair(article)}
            >
              {repairing ? '检查中…' : '修复'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
