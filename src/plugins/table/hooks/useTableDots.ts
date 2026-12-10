// 行列圆点（行列头/手柄）的显隐与常驻逻辑：hover 计数、光标入表常驻、定时隐藏。
import { useState, useCallback, useRef, useEffect } from 'react';
import { Path } from 'slate';
import type { Editor } from 'slate';
import { ReactEditor } from 'slate-react';
import type { CustomElement } from '@/core/types';

export const useTableDots = (editor: Editor, element: CustomElement) => {
  const [showDots, setShowDots] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const hoverCountRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);
  const isPinnedRef = useRef(false);

  // 检查光标是否在表格内
  const isCursorInTable = useCallback(() => {
    if (!editor.selection) return false;
    try {
      const tablePath = ReactEditor.findPath(editor, element);
      const selectionPath = editor.selection.anchor.path;
      return Path.isAncestor(tablePath, selectionPath);
    } catch {
      return false;
    }
  }, [editor, element]);

  // 光标进入表格 → 常驻显示
  useEffect(() => {
    const checkAndPin = () => {
      if (isCursorInTable()) {
        setIsPinned(true);
      }
    };
    checkAndPin();
  });

  // 鼠标事件：进入/离开 wrapper 和圆点
  const handleMouseEnter = useCallback(() => {
    hoverCountRef.current += 1;
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setShowDots(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    hoverCountRef.current -= 1;
    if (hoverCountRef.current <= 0) {
      hoverCountRef.current = 0;
      if (isPinnedRef.current) return;
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => {
        setShowDots(false);
      }, 300);
    }
  }, []);

  // 同步 ref
  useEffect(() => {
    isPinnedRef.current = isPinned;
  }, [isPinned]);

  // 清理定时器
  useEffect(() => {
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  /** 操作后让圆点常驻：点位操作（插行/插列、行列选中）后需要保持手柄可见 */
  const pinDots = useCallback(() => {
    setIsPinned(true);
    setShowDots(true);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  return {
    showDots,
    setShowDots,
    isPinned,
    setIsPinned,
    isCursorInTable,
    handleMouseEnter,
    handleMouseLeave,
    pinDots,
  };
};
