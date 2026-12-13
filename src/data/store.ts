// 数据内存态：启动时灌一次快照，之后页面同步读取
// 这样列表页不需要改成异步组件 —— 保持原来的同步选择器 API
import type { Descendant } from 'slate';
import type { ArticleIndex, Category, DataSource, Tag } from './types';

interface DataState {
  categories: Category[];
  tags: Tag[];
  articles: ArticleIndex[];
  source: DataSource;
}

let state: DataState = { categories: [], tags: [], articles: [], source: 'demo' };

/** 正文缓存：按篇懒加载，避免每次进详情都请求 */
const contentCache = new Map<string, Descendant[]>();

/* -------------------------------------------------------------------------
 * 数据变更订阅
 *
 * state 是原地更新的模块级单例，useMemo / React 都不知道它变了。
 * 以前列表页靠手动 listVersion++ 强制重算，漏一次就是“新建/复制后列表不刷新”。
 * 这里给 setDataState 加一个极小的发布订阅，页面用 useSyncExternalStore 订阅版本号即可。
 * ---------------------------------------------------------------------- */
type Listener = () => void;
const listeners = new Set<Listener>();
let dataVersion = 0;

export const getDataState = (): DataState => state;

/** 订阅数据变更，返回取消订阅函数 */
export function subscribeData(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 数据版本号：每次 setDataState 自增，供 useSyncExternalStore 当快照 */
export const getDataVersion = (): number => dataVersion;

export function setDataState(patch: Partial<DataState>) {
  state = { ...state, ...patch };
  dataVersion += 1;
  for (const listener of listeners) listener();
}

/** 只有本地后端（api）可写；线上静态快照与内置示例都是只读 */
export const canWrite = () => state.source === 'api';

export const getCachedContent = (id: string) => contentCache.get(id);
export const setCachedContent = (id: string, content: Descendant[]) => {
  contentCache.set(id, content);
};
export const clearCachedContent = (id: string) => {
  contentCache.delete(id);
};
export const clearContentCache = () => contentCache.clear();
