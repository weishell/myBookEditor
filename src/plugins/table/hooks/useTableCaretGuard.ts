// 全局监听：拦截 wrapper 内非单元格区域的默认行为，并兜底清空落到装饰层上的光标。
import { useEffect } from 'react';
import type { RefObject } from 'react';

export const useTableCaretGuard = (wrapperRef: RefObject<HTMLDivElement | null>) => {
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    // 1) 捕获阶段拦截：比 React 合成事件更早，确保浏览器默认行为被阻止
    const onMouseDownCapture = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t || !wrapper.contains(t)) return;

      // 白名单：td/th（可编辑单元格）
      const inCell = t.closest('td, th');
      if (inCell) return; // 正常点击单元格，放行

      // 白名单：已注册的交互控件
      const interactive = t.closest(
        [
          'button',
          '[class*="colHeader"]',
          '[class*="rowHeader"]',
          '[class*="selectionToolbar"]',
          '[class*="toolbarBtn"]',
          '[class*="resizeHandle"]',
          '[class*="contextMenu"]',
        ].join(','),
      );
      if (interactive) {
        // 交互控件：阻止默认行为（防光标）但允许事件传播（让 onClick 正常触发）
        e.preventDefault();
        return;
      }

      // 非法区域（空白、dot、indicator、Highlight 等）：
      // 阻止默认行为，光标不会落到这些装饰/空白区域（原调试 console.log 已移除）
      e.preventDefault();
      e.stopPropagation();
    };

    // 2) selectionchange 兜底：如果光标意外落在 wrapper 内但不在 td/th 内，立即清空
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed === false) {
        // 有非折叠选区（用户选中文字）时不清空
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          const startEl =
            range.startContainer.nodeType === 1
              ? (range.startContainer as Element)
              : range.startContainer.parentElement;
          if (startEl && wrapper.contains(startEl)) {
            const inCell = startEl.closest('td, th');
            if (!inCell) {
              // 选区在 wrapper 内但不在单元格内 → 清空
              sel.removeAllRanges();
            }
          }
        }
        return;
      }
      // 折叠选区（光标）
      const range = sel.getRangeAt(0);
      const startEl =
        range.startContainer.nodeType === 1
          ? (range.startContainer as Element)
          : range.startContainer.parentElement;
      if (!startEl || !wrapper.contains(startEl)) return;

      const inCell = startEl.closest('td, th');
      if (!inCell) {
        console.log('[Table] Caret landed outside cell, clearing:', {
          startContainerTag: range.startContainer.nodeName,
          startElTag: startEl.tagName,
          startElClass: typeof startEl.className === 'string' ? startEl.className : '',
          offset: range.startOffset,
        });
        sel.removeAllRanges();
      }
    };

    // 捕获阶段，最早执行
    document.addEventListener('mousedown', onMouseDownCapture, true);
    document.addEventListener('selectionchange', onSelectionChange);

    return () => {
      document.removeEventListener('mousedown', onMouseDownCapture, true);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [wrapperRef]);
};
