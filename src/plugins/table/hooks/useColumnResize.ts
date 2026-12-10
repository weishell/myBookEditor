// 列宽拖拽：拖动列边界实时改 <col> 宽度，松手后写回 table.attrs.colWidths。
import { useState, useCallback, useRef } from 'react';
import type { RefObject } from 'react';
import type { Editor } from 'slate';
import { ReactEditor } from 'slate-react';
import type { CustomElement } from '@/core/types';
import type { DotPosition } from '../table-types';
import { updateTable } from '../table-operations';
import type { TableAttrs } from '../table-operations';

interface Params {
  editor: Editor;
  element: CustomElement;
  tableRef: RefObject<HTMLTableElement | null>;
  wrapperRef: RefObject<HTMLDivElement | null>;
  colWidths: number[];
  colDotsRef: RefObject<DotPosition[]>;
}

export const useColumnResize = ({
  editor,
  element,
  tableRef,
  wrapperRef,
  colWidths,
  colDotsRef,
}: Params) => {
  const resizingRef = useRef<{
    colIndex: number;
    startX: number;
    startWidth: number;
    currentWidth: number;
  } | null>(null);
  const [draggingCol, setDraggingCol] = useState<number | null>(null);
  const [dragIndicatorX, setDragIndicatorX] = useState<number | null>(null);

  const handleResizeStart = useCallback(
    (colIndex: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (!tableRef.current) return;
      const startWidth = colWidths[colIndex] || 160;

      resizingRef.current = {
        colIndex,
        startX: e.clientX,
        startWidth,
        currentWidth: startWidth,
      };
      setDraggingCol(colIndex);

      const handleMove = (moveEvent: MouseEvent) => {
        if (!resizingRef.current || !wrapperRef.current) return;
        const delta = moveEvent.clientX - resizingRef.current.startX;
        const newWidth = Math.max(60, resizingRef.current.startWidth + delta);
        resizingRef.current.currentWidth = newWidth;

        const colLeft = colDotsRef.current[colIndex]?.left || 0;
        setDragIndicatorX(colLeft + newWidth);

        // 实时预览：直接改 <col> 宽度（列宽由 colgroup 控制，而非 cell）
        const colEls = tableRef.current?.querySelectorAll('col');
        if (colEls && colEls[colIndex]) {
          (colEls[colIndex] as HTMLElement).style.width = `${newWidth}px`;
        }
      };

      const handleUp = () => {
        if (!resizingRef.current) return;
        const { colIndex: ci, currentWidth } = resizingRef.current;

        try {
          const tablePath = ReactEditor.findPath(editor, element);
          const curAttrs = ((element.attrs || {}) as TableAttrs) || {};
          // 以「已补齐到真实列数」的 colWidths 为基准写入，而不是原始 attrs.colWidths：
          // 后者可能短于真实列数，写回后会把「缺列」固化进文档，多余列永远 0 宽。
          const curWidths =
            colWidths.length > 0
              ? [...colWidths]
              : Array.isArray(curAttrs.colWidths)
                ? [...(curAttrs.colWidths as number[])]
                : [];
          while (curWidths.length <= ci) curWidths.push(160);
          curWidths[ci] = currentWidth;
          // 列宽写入 table 节点 colWidths，与 cell 解耦
          updateTable(editor, tablePath, { colWidths: curWidths });
        } catch (err) {
          console.error('Update column width failed:', err);
        }

        resizingRef.current = null;
        setDraggingCol(null);
        setDragIndicatorX(null);
        document.removeEventListener('mousemove', handleMove);
        document.removeEventListener('mouseup', handleUp);
      };

      document.addEventListener('mousemove', handleMove);
      document.addEventListener('mouseup', handleUp);
    },
    [editor, element, colWidths, colDotsRef, tableRef, wrapperRef],
  );

  return { draggingCol, dragIndicatorX, handleResizeStart };
};
