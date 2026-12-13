// 可视区观察：元素进入视口（含 rootMargin 预留距离）后返回 true，之后保持 true 不再回退。
// 用途：媒体/文件块只在进入可视区时请求资源，避免打开文章就并发拉取所有视频、Word、文本预览。
import { useEffect, useState, type RefCallback } from 'react';

/**
 * @param rootMargin 提前触发的距离，默认上下各 600px（与目录懒加载的预留距离一致）
 * @returns [ref, inView] —— ref 挂到要观察的元素上；一旦可见，inView 永久为 true（不重复卸载/请求）
 */
export function useInView<T extends Element>(rootMargin = '600px 0px'): [RefCallback<T>, boolean] {
  const [node, setNode] = useState<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    if (!node || inView) return;
    // 极老环境没有 IntersectionObserver：直接视为可见，保证功能可用
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, inView, rootMargin]);

  return [setNode, inView];
}
