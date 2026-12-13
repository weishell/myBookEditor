// 悬浮横向滚动条：根据容器滚动进度绘制 track + thumb，点击 track 或拖动 thumb 同步滚动。
import React, { useState, useRef, useCallback, useEffect } from 'react';
import styles from './Table.module.less';

interface FloatingHScrollBarProps {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  thumbRef: React.RefObject<HTMLDivElement | null>;
  onScrubStart: () => void;
}

export const FloatingHScrollBar: React.FC<FloatingHScrollBarProps> = ({
  scrollRef,
  thumbRef,
  onScrubStart,
}) => {
  const [progress, setProgress] = useState(0);
  // 拖拽状态：pointerId / 按下位置 / 起始滚动 / 是否已产生位移（未位移放起视为单击跳转）
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startScrollLeft: number;
    moved: boolean;
  } | null>(null);

  // 同步 thumb 位置到滚动进度
  const sync = useCallback(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const max = sc.scrollWidth - sc.clientWidth;
    setProgress(max > 0 ? sc.scrollLeft / max : 0);
  }, [scrollRef]);

  useEffect(() => {
    sync();
    const sc = scrollRef.current;
    if (!sc) return;
    sc.addEventListener('scroll', sync, { passive: true });
    return () => sc.removeEventListener('scroll', sync);
  }, [sync, scrollRef]);

  const sc = scrollRef.current;
  const viewport = sc ? sc.clientWidth : 0;
  const maxScroll = sc ? sc.scrollWidth - sc.clientWidth : 0;
  // 滑块宽度 = 可视/内容比例，留最小宽度便于点按
  const thumbWidth = maxScroll > 0 ? Math.max(36, viewport * (viewport / sc!.scrollWidth)) : 36;

  // 仅"滑块"可拖（比例映射，贴近原生滚动条手感）。事件只绑在滑块上，
  // 轨道不再拦截整条拖拽 → 鼠标在滑块之外的空处按住不会被误拖。
  const onThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!(e.button === 0)) return;
    try {
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    } catch {
      /* 忽略捕获失败 */
    }
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startScrollLeft: scrollRef.current ? scrollRef.current.scrollLeft : 0,
      moved: false,
    };
    onScrubStart();
  };

  const onThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    const sc = scrollRef.current;
    if (!st || !sc || st.pointerId !== e.pointerId) return;
    // 只有左键真正按下才滚（松手后 buttons=0，任何移动都不会再滚）
    if (!(e.buttons & 1)) return;
    const dx = e.clientX - st.startClientX;
    if (!st.moved && Math.abs(dx) < 2) return;
    st.moved = true;
    const travel = viewport - thumbWidth;
    const factor = travel > 0 && maxScroll > 0 ? maxScroll / travel : 1;
    sc.scrollLeft = Math.min(Math.max(0, st.startScrollLeft + dx * factor), maxScroll);
  };

  const onThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStateRef.current = null;
    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch {
      /* 未捕获则忽略 */
    }
  };

  // 捕获丢失（系统中断、切换标签页、指针被抢占）时清空拖拽状态
  const onLostCapture = () => {
    dragStateRef.current = null;
  };

  // 窗口级兜底：指针在滚动条外松开 / 系统中断取消时也清空拖拽状态
  useEffect(() => {
    const endDrag = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, []);

  return (
    <div className={styles.hScrollTrack} onMouseEnter={onScrubStart}>
      <div
        ref={thumbRef}
        className={styles.hScrollThumb}
        style={{
          left: progress * (viewport - thumbWidth),
          width: thumbWidth,
        }}
        onPointerDown={onThumbPointerDown}
        onPointerMove={onThumbPointerMove}
        onPointerUp={onThumbPointerUp}
        onLostPointerCapture={onLostCapture}
      />
    </div>
  );
};
