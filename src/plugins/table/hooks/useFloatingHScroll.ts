// 悬浮横向滚动条：hover 表格时浮现，解决行多时原生滚动条沉底看不见。
import { useState, useCallback, useRef, useEffect } from 'react';
import type { RefObject } from 'react';

export const useFloatingHScroll = (scrollRef: RefObject<HTMLDivElement | null>) => {
  const [hScrollVisible, setHScrollVisible] = useState(false);
  const [hScrollRect, setHScrollRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  }>({ left: 0, top: 0, width: 0, height: 0 });
  const hScrollHideTimer = useRef<number | null>(null);
  const hScrollThumbRef = useRef<HTMLDivElement>(null);

  // 原生横向滚动条是否可见：当表格底部仍在可视区内时，原生滚动条本来就看得见、好用，
  // 此时悬浮滚动条应完全隐藏、直接沿用原生滚动条，避免两者互相干扰。
  const [hsNativeVisible, setHsNativeVisible] = useState(true);

  // 实时跟踪表格底部是否落在视口内（决定用原生滚动条还是悬浮滚动条）
  useEffect(() => {
    const measure = () => {
      const sc = scrollRef.current;
      if (!sc) return;
      const r = sc.getBoundingClientRect();
      // 底部一点余量内进入视口 → 原生横向滚动条可见 → 悬浮条不接管
      setHsNativeVisible(r.bottom <= window.innerHeight - 8);
    };
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    const scroller = scrollRef.current;
    if (scroller) scroller.addEventListener('scroll', measure);
    return () => {
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
      if (scroller) scroller.removeEventListener('scroll', measure);
    };
  }, [scrollRef]);

  // 计算悬浮滚动条在视口内的矩形（fixed 定位）。
  // 表格行多时容器底部可能在视口外，故取「容器可视底部」与「视口底部(留 16px)」的较小值，
  // 保证 hover 表格任意位置，横向滚动条都浮在当前视口内可见、可拖。
  const updateHScrollRect = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    const vh = window.innerHeight;
    const top = Math.max(rect.top + 40, Math.min(rect.bottom - 12, vh - 16));
    setHScrollRect({
      left: rect.left,
      top,
      width: rect.width,
      height: Math.max(0, rect.bottom - rect.top),
    });
  }, [scrollRef]);

  const showHScroll = useCallback(() => {
    if (hScrollHideTimer.current) {
      window.clearTimeout(hScrollHideTimer.current);
      hScrollHideTimer.current = null;
    }
    updateHScrollRect();
    setHScrollVisible(true);
  }, [updateHScrollRect]);

  const hideHScroll = useCallback(() => {
    if (hScrollHideTimer.current) window.clearTimeout(hScrollHideTimer.current);
    hScrollHideTimer.current = window.setTimeout(() => {
      setHScrollVisible(false);
    }, 400);
  }, []);

  // hover / 窗口滚动 / 容器滚动时保持悬浮滚动条贴在视口内
  useEffect(() => {
    if (!hScrollVisible || !scrollRef.current) return;
    updateHScrollRect();
    const update = () => updateHScrollRect();
    let raf = 0;
    const onScrollOrResize = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        update();
      });
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    const scroller = scrollRef.current;
    scroller.addEventListener('scroll', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      scroller.removeEventListener('scroll', onScrollOrResize);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [hScrollVisible, updateHScrollRect, scrollRef]);

  return {
    hScrollVisible,
    hScrollRect,
    hScrollThumbRef,
    hsNativeVisible,
    showHScroll,
    hideHScroll,
  };
};
