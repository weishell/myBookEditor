import { useState, useEffect, useCallback, useRef } from 'react';
import type { Editor, Node } from 'slate';
import { BlockElementType } from '@/enums';

export interface HeadingItem {
  id: string;
  level: number;
  text: string;
  path: number[];
}

export function useHeadings(editor: Editor | null) {
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const headingsRef = useRef<HeadingItem[]>([]);
  const activeIdRef = useRef<string>('');
  // 标题 id → DOM 元素缓存：滚动时不再为每个标题做一次 querySelectorAll
  const elementMapRef = useRef<Map<string, HTMLElement>>(new Map());
  // 点击目录发起的"程序化滚动"进行中 → 跳过滚动监听的 active 更新，避免中间经过的标题被依次点亮
  const programmaticScrollRef = useRef<{ active: boolean; targetId: string; unlockAt: number }>({
    active: false,
    targetId: '',
    unlockAt: 0,
  });
  const unlockTimerRef = useRef<number | null>(null);

  /** 取标题 DOM：优先用缓存，节点被 Slate 重建（isConnected=false）时再查一次 */
  const getHeadingElement = useCallback((id: string): HTMLElement | null => {
    const cached = elementMapRef.current.get(id);
    if (cached?.isConnected) return cached;
    const el = findHeadingElement(id);
    if (el) elementMapRef.current.set(id, el);
    return el;
  }, []);

  const extractHeadings = useCallback((editorInstance: Editor): HeadingItem[] => {
    const nodes = editorInstance.children as Node[];
    const result: HeadingItem[] = [];

    const walk = (nodeList: Node[], path: number[]) => {
      for (let i = 0; i < nodeList.length; i++) {
        const node = nodeList[i] as any;
        const currentPath = [...path, i];

        if (node.type === BlockElementType.HEADING) {
          const level = node.attrs?.level || 1;
          if (level >= 1 && level <= 6) {
            const text = extractText(node);
            if (text) {
              result.push({
                id: node.id || `heading-${currentPath.join('-')}`,
                level,
                text,
                path: currentPath,
              });
            }
          }
        }

        if (node.children && Array.isArray(node.children)) {
          walk(node.children, currentPath);
        }
      }
    };

    walk(nodes, []);
    return result;
  }, []);

  // 根据滚动位置更新当前活跃标题（手动滚动才生效）
  const updateActiveHeading = useCallback(() => {
    // 程序化滚动期间，不允许被滚动中途的位置覆盖 activeId
    if (programmaticScrollRef.current.active) {
      const now = Date.now();
      if (now < programmaticScrollRef.current.unlockAt) {
        return;
      }
      // 超时兜底：到了时间即使没收到 scrollend / 回调也解锁
      programmaticScrollRef.current.active = false;
    }

    const headingList = headingsRef.current;
    if (headingList.length === 0) return;

    const scrollY = window.scrollY + 120;
    let current = headingList[0].id;

    for (const h of headingList) {
      const el = getHeadingElement(h.id);
      if (el) {
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (top <= scrollY) {
          current = h.id;
        }
      }
    }

    if (current !== activeIdRef.current) {
      activeIdRef.current = current;
      setActiveId(current);
    }
  }, [getHeadingElement]);

  // 滚动到指定标题（直接停在目标，不会依次高亮中间标题）
  const scrollToHeading = useCallback(
    (id: string) => {
      const el = getHeadingElement(id);
      if (!el) return;

      // 1) 直接高亮目标
      activeIdRef.current = id;
      setActiveId(id);

      // 2) 加锁：滚动期间忽略 scroll 触发的 active 更新
      const duration = 550;
      programmaticScrollRef.current = {
        active: true,
        targetId: id,
        unlockAt: Date.now() + duration + 100,
      };
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
      }

      // 3) 单次 scrollTo，无二阶段跳变
      const top = el.getBoundingClientRect().top + window.scrollY - 100;
      window.scrollTo({ top, behavior: 'smooth' });

      // 4) 动画结束后强制锁定目标 activeId，不靠位置重算（避免边界抖动/跳错）
      unlockTimerRef.current = window.setTimeout(() => {
        programmaticScrollRef.current.active = false;
        activeIdRef.current = id;
        setActiveId(id);
        if (unlockTimerRef.current !== null) {
          window.clearTimeout(unlockTimerRef.current);
          unlockTimerRef.current = null;
        }
      }, duration + 150);
    },
    [getHeadingElement],
  );

  useEffect(() => {
    if (!editor) return;

    headingsRef.current = extractHeadings(editor);
    setHeadings(headingsRef.current);

    // 重建 id → DOM 缓存（标题增删/改标题后元素会变）
    const refreshElementCache = () => {
      const map = new Map<string, HTMLElement>();
      for (const h of headingsRef.current) {
        const el = findHeadingElement(h.id);
        if (el) map.set(h.id, el);
      }
      elementMapRef.current = map;
    };
    refreshElementCache();
    updateActiveHeading();

    // 滚动节流：最多 10 次/秒。active 计算要读每个标题的 rect，
    // 按帧跑在长文档里是主要掉帧来源；100ms 的延迟用户感知不到。
    const SCROLL_THROTTLE_MS = 100;
    let lastScrollRun = 0;
    let scrollTimer: number | null = null;
    const handleScroll = () => {
      const elapsed = performance.now() - lastScrollRun;
      if (elapsed >= SCROLL_THROTTLE_MS) {
        lastScrollRun = performance.now();
        updateActiveHeading();
        return;
      }
      if (scrollTimer !== null) return;
      scrollTimer = window.setTimeout(() => {
        scrollTimer = null;
        lastScrollRun = performance.now();
        updateActiveHeading();
      }, SCROLL_THROTTLE_MS - elapsed);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });

    // 提取标题要遍历整棵树，不能每敲一个字就跑一遍：
    // 200ms 合并一次，且标题没变化时保持原数组引用，跳过多余的目录重渲染。
    let headingTimer: number | null = null;
    const scheduleHeadingRefresh = () => {
      if (headingTimer !== null) return;
      headingTimer = window.setTimeout(() => {
        headingTimer = null;
        const next = extractHeadings(editor);
        if (!isSameHeadings(headingsRef.current, next)) {
          headingsRef.current = next;
          setHeadings(next);
          refreshElementCache();
        }
        updateActiveHeading();
      }, 200);
    };

    const { onChange } = editor;
    editor.onChange = () => {
      onChange();
      scheduleHeadingRefresh();
    };

    return () => {
      window.removeEventListener('scroll', handleScroll);
      editor.onChange = onChange;
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
      }
      if (headingTimer !== null) {
        window.clearTimeout(headingTimer);
      }
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
      }
    };
  }, [editor, extractHeadings, updateActiveHeading]);

  return { headings, activeId, scrollToHeading };
}

/** 标题是否没变（id/层级/文字）：没变就不 setHeadings，避免目录无意义重渲染 */
function isSameHeadings(a: HeadingItem[], b: HeadingItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].level !== b[i].level || a[i].text !== b[i].text) {
      return false;
    }
  }
  return true;
}

function extractText(node: any): string {
  if (!node.children) return '';
  return node.children
    .map((child: any) => {
      if (child.text) return child.text;
      if (child.children) return extractText(child);
      return '';
    })
    .join('');
}

function findHeadingElement(id: string): HTMLElement | null {
  const elements = document.querySelectorAll(`[data-plugin-id="${id}"]`);
  for (const el of elements) {
    const heading = el.querySelector('h1, h2, h3, h4, h5, h6');
    if (heading) return heading as HTMLElement;
    return el as HTMLElement;
  }
  return null;
}
