// 右键菜单：弹出位置、目标格上下文（是否合并/背景色）、以及全部菜单动作分发。
import { useState, useCallback, useMemo } from 'react';
import { Editor, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import type { CustomElement } from '@/core/types';
import type { CellRange } from '../table-types';
import type { TableMenuAction } from '../TableContextMenu';
import { computeGrid } from '../table-grid';
import {
  insertRowAt,
  insertColumnAt,
  deleteRowAt,
  deleteColumnAt,
  mergeCells,
  splitCell,
  setCellBgColor,
  setCellRangeBgColor,
  setCellVertAlign,
  setCellRangeVertAlign,
  setRowBgColor,
  setTableBorder,
  deleteTable,
  getLogicalCell,
} from '../table-operations';
import type { TableCellAttrs, TableRowAttrs } from '../table-operations';

interface Params {
  editor: Editor;
  element: CustomElement;
  getCellFromPoint: (clientX: number, clientY: number) => { row: number; col: number } | null;
  cellRange: CellRange | null;
  selectedRow: number | null;
  selectedCol: number | null;
  setCellRange: (range: CellRange | null) => void;
  setSelectedRow: (row: number | null) => void;
  setSelectedCol: (col: number | null) => void;
}

export const useTableMenu = ({
  editor,
  element,
  getCellFromPoint,
  cellRange,
  selectedRow,
  selectedCol,
  setCellRange,
  setSelectedRow,
  setSelectedCol,
}: Params) => {
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  // 右键弹出的目标逻辑格（行/列），作为合并拆分/颜色等操作的锚点
  const [menuCell, setMenuCell] = useState<{ row: number; col: number } | null>(null);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      // 右键目标必须真的落在 <td>/<th> 上：wrapper 是横向滚动容器、比 <table> 宽，
      // 表格右侧/下方的大片空白同样属于 wrapper，事件也会冒泡到这里。
      // DOM 目标判定零延迟、不依赖行列测量结果，是「是否在表格内」的第一道硬门槛。
      const target = e.target as Element | null;
      if (!target?.closest?.('td, th')) {
        setMenuVisible(false);
        setMenuCell(null);
        setCellRange(null);
        setSelectedRow(null);
        setSelectedCol(null);
        return;
      }
      const cell = getCellFromPoint(e.clientX, e.clientY);
      // 几何命中兜底：极少数情况下测量尚未就绪，单元格内也拿不到行列，
      // 此时仍按「表内右键」处理，只是没有精确的 menuCell。
      if (!cell) {
        setMenuVisible(false);
        setMenuCell(null);
        setCellRange(null);
        setSelectedRow(null);
        setSelectedCol(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setMenuCell(cell);
      setMenuPosition({ x: e.clientX, y: e.clientY });
      setMenuVisible(true);
    },
    [getCellFromPoint, setCellRange, setSelectedRow, setSelectedCol],
  );

  const handleCloseMenu = useCallback(() => {
    setMenuVisible(false);
    setMenuCell(null);
  }, []);

  // 重建后把光标放回合并/拆分后的左上格，避免选区悬空
  const restoreIntoTable = useCallback(
    (tablePath: number[]) => {
      try {
        Transforms.select(editor, Editor.start(editor, [...tablePath, 0, 0]));
      } catch {
        /* ignore */
      }
    },
    [editor],
  );

  // 右键菜单的目标上下文：是否多格选区 / 目标是否为合并格 / 背景色等
  const menuInfo = useMemo(() => {
    if (!menuVisible) {
      return { hasRange: false, isMerged: false, cellBg: '', rowBg: '' };
    }
    const target = menuCell ?? (cellRange ? { row: cellRange.r0, col: cellRange.c0 } : null);
    let isMerged = false;
    let cellBg = '';
    let rowBg = '';
    try {
      const tablePath = ReactEditor.findPath(editor, element);
      if (target) {
        const info = getLogicalCell(editor, tablePath, target.row, target.col);
        if (info) {
          const ca = (info.node.attrs || {}) as TableCellAttrs;
          isMerged = (ca.colspan ?? 1) > 1 || (ca.rowspan ?? 1) > 1;
          cellBg = ca.bgColor || '';
        }
      }
      const tRow = selectedRow ?? target?.row;
      if (tRow != null) {
        const rowNode = (element.children as CustomElement[] | undefined)?.[tRow];
        rowBg = ((rowNode?.attrs || {}) as TableRowAttrs).bgColor || '';
      }
    } catch {
      /* ignore */
    }
    return {
      hasRange: cellRange !== null || selectedRow !== null || selectedCol !== null,
      isMerged,
      cellBg,
      rowBg,
    };
  }, [menuVisible, menuCell, cellRange, selectedRow, selectedCol, editor, element]);

  const handleMenuAction = useCallback(
    (action: TableMenuAction, payload?: any) => {
      try {
        const tablePath = ReactEditor.findPath(editor, element);
        const target = menuCell ?? (cellRange ? { row: cellRange.r0, col: cellRange.c0 } : null);
        const tRow = selectedRow ?? target?.row ?? null;
        const tCol = selectedCol ?? target?.col ?? null;

        switch (action) {
          case 'merge': {
            // 跨格选区 / 选中整行 / 选中整列 → 合成对应矩形
            let rr0: number | undefined;
            let cc0: number | undefined;
            let rr1: number | undefined;
            let cc1: number | undefined;
            if (cellRange) {
              rr0 = cellRange.r0;
              cc0 = cellRange.c0;
              rr1 = cellRange.r1;
              cc1 = cellRange.c1;
            } else if (selectedRow !== null) {
              const g = computeGrid(element);
              rr0 = rr1 = selectedRow;
              cc0 = 0;
              cc1 = g.cols - 1;
            } else if (selectedCol !== null) {
              const g = computeGrid(element);
              rr0 = 0;
              rr1 = g.rows - 1;
              cc0 = cc1 = selectedCol;
            }
            if (rr0 !== undefined) {
              mergeCells(editor, tablePath, rr0, cc0!, rr1!, cc1!);
              setCellRange(null);
              setSelectedRow(null);
              setSelectedCol(null);
              restoreIntoTable(tablePath);
            }
            break;
          }
          case 'split':
            if (target) {
              splitCell(editor, tablePath, target.row, target.col);
              restoreIntoTable(tablePath);
            }
            break;
          case 'cellColor':
            if (cellRange) {
              setCellRangeBgColor(
                editor,
                tablePath,
                cellRange.r0,
                cellRange.c0,
                cellRange.r1,
                cellRange.c1,
                payload,
              );
            } else if (target) {
              setCellBgColor(editor, tablePath, target.row, target.col, payload);
            }
            break;
          case 'vertAlign':
            if (cellRange) {
              setCellRangeVertAlign(
                editor,
                tablePath,
                cellRange.r0,
                cellRange.c0,
                cellRange.r1,
                cellRange.c1,
                payload as 'top' | 'middle' | 'bottom',
              );
            } else if (target) {
              setCellVertAlign(
                editor,
                tablePath,
                target.row,
                target.col,
                payload as 'top' | 'middle' | 'bottom',
              );
            }
            break;
          case 'rowColor':
            if (tRow !== null) setRowBgColor(editor, tablePath, tRow, payload);
            break;
          case 'borderColor':
            setTableBorder(editor, tablePath, { borderColor: payload });
            break;
          case 'borderWidth':
            setTableBorder(editor, tablePath, { borderWidth: payload });
            break;
          case 'insertRow':
            if (tRow !== null) insertRowAt(editor, tablePath, tRow + 1);
            break;
          case 'deleteRow':
            if (tRow !== null) deleteRowAt(editor, tablePath, tRow);
            break;
          case 'insertColumn':
            if (tCol !== null) insertColumnAt(editor, tablePath, tCol + 1);
            break;
          case 'deleteColumn':
            if (tCol !== null) deleteColumnAt(editor, tablePath, tCol);
            break;
          case 'deleteTable':
            deleteTable(editor, tablePath);
            break;
          default:
            break;
        }
      } catch (err) {
        console.error('Table menu action failed:', err);
      }
    },
    // setCellRange/setSelectedRow/setSelectedCol 来自选区 hook，引用稳定，无需进入依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, element, menuCell, cellRange, selectedRow, selectedCol, restoreIntoTable],
  );

  return {
    menuVisible,
    menuPosition,
    menuInfo,
    handleContextMenu,
    handleCloseMenu,
    handleMenuAction,
  };
};
