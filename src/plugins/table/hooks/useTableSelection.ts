// 表格选区：跨单元格拖选、行列选中/删除/插行插列、hover 预览与 wrapper 的鼠标事件。
import { useState, useCallback, useRef, useEffect } from 'react';
import type { RefObject } from 'react';
import { Editor, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import type { CustomElement } from '@/core/types';
import type { CellRange } from '../table-types';
import {
  insertRowAt,
  insertColumnAt,
  deleteRowAt,
  deleteColumnAt,
  setHeaderRow,
  setHeaderColumn,
} from '../table-operations';
import type { TableAttrs } from '../table-operations';

interface Params {
  editor: Editor;
  element: CustomElement;
  wrapperRef: RefObject<HTMLDivElement | null>;
  getCellFromPoint: (clientX: number, clientY: number) => { row: number; col: number } | null;
  colLayouts: Array<{ left: number; width: number }>;
  scrollLeft: number;
  isCursorInTable: () => boolean;
  pinDots: () => void;
  setIsPinned: (value: boolean) => void;
  setShowDots: (value: boolean) => void;
}

export const useTableSelection = ({
  editor,
  element,
  wrapperRef,
  getCellFromPoint,
  colLayouts,
  scrollLeft,
  isCursorInTable,
  pinDots,
  setIsPinned,
  setShowDots,
}: Params) => {
  // 行列选中状态
  const [selectedRow, setSelectedRow] = useState<number | null>(null);
  const [selectedCol, setSelectedCol] = useState<number | null>(null);

  // 跨单元格拖拽选中的矩形范围（合并/拆分等操作的基础）。r0/c0=锚点格，r1/c1=当前格。
  const [cellRange, setCellRange] = useState<CellRange | null>(null);
  const cellDragRef = useRef<{
    anchorRow: number;
    anchorCol: number;
    moved: boolean;
    startX: number;
    startY: number;
  } | null>(null);

  // hover 预览状态
  const [hoveredRow, setHoveredRow] = useState<number | null>(null);
  const [hoveredCol, setHoveredCol] = useState<number | null>(null);

  // 抑制 DocBar：拖选期间让 docbar-context 清空 activeElement，避免"选中整格区域"时误弹块工具栏
  const setDocbarCellSelect = useCallback((selecting: boolean) => {
    window.dispatchEvent(new CustomEvent('trae:table-cell-select', { detail: { selecting } }));
  }, []);

  // ========== 跨单元格拖拽选中 ==========
  useEffect(() => {
    const takeOver = () => {
      // 接管拖拽：清掉浏览器/Slate 正在做的文本选区，避免后续误选文字或光标乱跑
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) sel.removeAllRanges();
      Transforms.deselect(editor);
      setDocbarCellSelect(true);
    };

    const resolveCell = (e: MouseEvent) => getCellFromPoint(e.clientX, e.clientY);

    const onMouseMove = (e: MouseEvent) => {
      const drag = cellDragRef.current;
      if (!drag) return;
      if (!(e.buttons & 1)) {
        // 鼠标已抬起但 move 最后触发 → 按抬起处理
        if (cellDragRef.current) cellDragRef.current = null;
        return;
      }
      const cell = resolveCell(e);
      if (!cell) return;
      // 只有指针真正进入「不同」的单元格，才进入整格选中。
      // 仍停在锚点格内时不做任何接管，保留浏览器原生文本选择（同格内可正常选字）。
      if (!drag.moved) {
        if (cell.row === drag.anchorRow && cell.col === drag.anchorCol) return;
        drag.moved = true;
        takeOver();
      }
      setCellRange({
        r0: drag.anchorRow,
        c0: drag.anchorCol,
        r1: cell.row,
        c1: cell.col,
      });
    };

    const onMouseUp = (e: MouseEvent) => {
      // 出口双保险：只有左键 mouseup 才有权清空选区。
      // 即使 dragRef 意外被非左键设置（如右键），也绝不在 mouseup 清 cellRange。
      if (e.button !== 0) return;
      const drag = cellDragRef.current;
      if (!drag) return;
      // 单击（无位移）→ 回到单格编辑，清空范围
      if (!drag.moved) setCellRange(null);
      cellDragRef.current = null;
      // 不再在此关掉 DocBar 抑制：只要还留有 cellRange/行列选中，
      // 由下方「选中存在性」effect 持续保持抑制，避免选区高亮时误弹块工具栏
    };

    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseup', onMouseUp, true);
    return () => {
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('mouseup', onMouseUp, true);
      setDocbarCellSelect(false);
    };
  }, [editor, setDocbarCellSelect, getCellFromPoint]);

  // 只要还存在跨格选区 / 行列选中，就持续抑制 DocBar 弹出；
  // 选中清除后恢复。这是问题修复1：选中单元格时不该出现块工具栏
  useEffect(() => {
    const active = cellRange !== null || selectedRow !== null || selectedCol !== null;
    setDocbarCellSelect(active);
    return () => {
      setDocbarCellSelect(false);
    };
  }, [cellRange, selectedRow, selectedCol, setDocbarCellSelect]);

  // ========== 行列选中 ==========
  const handleSelectRow = useCallback(
    (rowIndex: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSelectedRow((prev) => (prev === rowIndex ? null : rowIndex));
      setSelectedCol(null);
      setCellRange(null);
      setHoveredCol(null);
      setHoveredRow(null);
      setIsPinned(true);
      setShowDots(true);
      // 同步设置 Slate 选区到该行的第一个单元格，确保 useEffect 检查时匹配
      try {
        const tablePath = ReactEditor.findPath(editor, element);
        const cellPath = [...tablePath, rowIndex, 0];
        Transforms.select(editor, Editor.start(editor, cellPath));
      } catch {
        /* ignore */
      }
    },
    [editor, element, setIsPinned, setShowDots],
  );

  const handleSelectCol = useCallback(
    (colIndex: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSelectedCol((prev) => (prev === colIndex ? null : colIndex));
      setSelectedRow(null);
      setCellRange(null);
      setHoveredCol(null);
      setHoveredRow(null);
      setIsPinned(true);
      setShowDots(true);
      // 同步设置 Slate 选区到该列的第一个单元格，确保 useEffect 检查时匹配
      try {
        const tablePath = ReactEditor.findPath(editor, element);
        const cellPath = [...tablePath, 0, colIndex];
        Transforms.select(editor, Editor.start(editor, cellPath));
      } catch {
        /* ignore */
      }
    },
    [editor, element, setIsPinned, setShowDots],
  );

  const handleDeleteSelectedRow = useCallback(() => {
    if (selectedRow === null) return;
    try {
      const tablePath = ReactEditor.findPath(editor, element);
      // 删除前先清空选区，防止 Slate normalize 后把选区锚到相邻 cell
      Transforms.deselect(editor);
      ReactEditor.blur(editor);
      deleteRowAt(editor, tablePath, selectedRow);
      setSelectedRow(null);
      // 删除后再次清空（防止 normalize 重新设置选区）
      Transforms.deselect(editor);
      ReactEditor.blur(editor);
      // DOM 兜底
      const domSel = window.getSelection?.();
      if (domSel && domSel.rangeCount > 0) domSel.removeAllRanges();
      const ae = document.activeElement as HTMLElement | null;
      ae?.blur?.();
    } catch (err) {
      console.error('Delete row failed:', err);
    }
  }, [selectedRow, editor, element]);

  const handleDeleteSelectedCol = useCallback(() => {
    if (selectedCol === null) return;
    try {
      const tablePath = ReactEditor.findPath(editor, element);
      // 删除前先清空选区，防止 Slate normalize 后把选区锚到相邻 cell
      Transforms.deselect(editor);
      ReactEditor.blur(editor);
      deleteColumnAt(editor, tablePath, selectedCol);
      setSelectedCol(null);
      // 删除后再次清空（防止 normalize 重新设置选区）
      Transforms.deselect(editor);
      ReactEditor.blur(editor);
      // DOM 兜底
      const domSel = window.getSelection?.();
      if (domSel && domSel.rangeCount > 0) domSel.removeAllRanges();
      const ae = document.activeElement as HTMLElement | null;
      ae?.blur?.();
    } catch (err) {
      console.error('Delete column failed:', err);
    }
  }, [selectedCol, editor, element]);

  const tableAttrs = ((element.attrs || {}) as TableAttrs) || {};
  const headerRows = tableAttrs.headerRows || [];
  const headerCols = tableAttrs.headerCols || [];

  const rowIsHeader = selectedRow !== null && headerRows.includes(selectedRow);
  const colIsHeader = selectedCol !== null && headerCols.includes(selectedCol);

  const handleToggleHeaderRow = () => {
    if (selectedRow === null) return;
    const tablePath = ReactEditor.findPath(editor, element);
    setHeaderRow(editor, tablePath, selectedRow, !rowIsHeader);
  };

  const handleToggleHeaderCol = () => {
    if (selectedCol === null) return;
    const tablePath = ReactEditor.findPath(editor, element);
    setHeaderColumn(editor, tablePath, selectedCol, !colIsHeader);
  };

  const handleInsertRow = useCallback(
    (at: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      pinDots();
      setHoveredRow(null);
      setHoveredCol(null);
      try {
        const path = ReactEditor.findPath(editor, element);
        insertRowAt(editor, path, at);
        // 选中索引跟随原行：在选中行上方插入时，原行下移一格
        setSelectedRow((prev) => (prev !== null && at <= prev ? prev + 1 : prev));
      } catch (err) {
        console.error('Insert row failed:', err);
      }
    },
    [editor, element, pinDots],
  );

  const handleInsertColumn = useCallback(
    (at: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      pinDots();
      setHoveredRow(null);
      setHoveredCol(null);
      try {
        const path = ReactEditor.findPath(editor, element);
        insertColumnAt(editor, path, at);
        // 选中索引跟随原列：在选中列左侧插入时，原列右移一格
        setSelectedCol((prev) => (prev !== null && at <= prev ? prev + 1 : prev));
      } catch (err) {
        console.error('Insert column failed:', err);
      }
    },
    [editor, element, pinDots],
  );

  // ========== hover 检测（列头区域）==========
  const lastMouseMoveRef = useRef(0);

  const handleWrapperMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const now = Date.now();
      if (now - lastMouseMoveRef.current < 50) return;
      lastMouseMoveRef.current = now;
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      const wrapperRect = wrapper.getBoundingClientRect();
      const y = e.clientY - wrapperRect.top;
      if (y < 0 || y > 14) {
        setHoveredCol(null);
        return;
      }
      // colLayouts 是内容坐标，鼠标 x 须加回滚动偏移
      const x = e.clientX - wrapperRect.left + scrollLeft;
      for (let i = 0; i < colLayouts.length; i++) {
        const left = colLayouts[i].left;
        const right = left + colLayouts[i].width;
        if (x >= left && x < right) {
          setHoveredCol(i);
          return;
        }
      }
      setHoveredCol(null);
    },
    [colLayouts, scrollLeft, wrapperRef],
  );

  // wrapper 的 mousedown：左键在单元格内记录拖选锚点，并拦截非白名单区域的默认行为
  const handleWrapperMouseDown = useCallback(
    (e: React.MouseEvent) => {
      // 只处理左键：右键/中键绝不设置拖选锚点。
      // 否则右键 mousedown 也会设置 cellDragRef（moved:false），随后右键 mouseup
      // 走到 onMouseUp 的 `if (!drag.moved) setCellRange(null)`，把已有跨格选区清掉
      // ——表现为「表格区域内右键，选区消失」；表外右键不经过此 handler 所以不受影响。
      // 是否中招取决于右键期间是否夹带一个 mousemove（move 会提前清掉 dragRef），
      // 这由输入设备决定，因此不同电脑表现不同。
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      // 右键菜单（面板/遮罩）内点击：既不当成单元格拖选锚点，
      // 也不清掉已有选区，避免「上色后选区消失」（问题修复3）
      if (t.closest && t.closest('[data-table-menu]')) {
        return;
      }
      // 记录锚点：在单元格内按下即可能开始拖选（跨格才接管，单击仍正常编辑）
      const anchorCell = getCellFromPoint(e.clientX, e.clientY);
      if (anchorCell) {
        cellDragRef.current = {
          anchorRow: anchorCell.row,
          anchorCol: anchorCell.col,
          moved: false,
          startX: e.clientX,
          startY: e.clientY,
        };
      }
      // Bug 1：点击 wrapper 内非单元格、非交互控件时，事件会冒泡到外层
      // Slate contentEditable 并产生光标。仅对白名单节点放行：
      if (t.closest) {
        const editable =
          t.closest('td, th') ||
          t.closest(
            // 合法交互控件 / 覆盖层
            [
              'button',
              '[class*="colHeader"]',
              '[class*="rowHeader"]',
              '[class*="selectionToolbar"]',
              '[class*="toolbarBtn"]',
              '[class*="indicatorLine"]',
              '[class*="resizeHandle"]',
              '[class*="Highlight"]', // hover/selected/drag 高亮
              '[class*="dot"]',
              '[class*="contextMenu"]',
            ].join(','),
          );
        if (!editable) {
          // 不属于可编辑单元格 且 不属于交互控件 → 阻止冒泡到外层 contentEditable 产生光标
          e.preventDefault();
          e.stopPropagation();
        }
      }
    },
    [getCellFromPoint],
  );

  // 点击其他单元格时取消行列选中（通过监听 Slate 选区，但不依赖 selectedCol 状态避免循环）
  const selectedRowRef = useRef(selectedRow);
  const selectedColRef = useRef(selectedCol);
  selectedRowRef.current = selectedRow;
  selectedColRef.current = selectedCol;

  useEffect(() => {
    // 只在 selectedRow/Col 从 null 变为有值时不需要检查，从有值变为 null 时也不需要检查
    // 这里只在 editor.selection 变化时检查是否点击了其他单元格
    if (selectedRowRef.current === null && selectedColRef.current === null) return;
    if (!editor.selection || !isCursorInTable()) return;

    try {
      const tablePath = ReactEditor.findPath(editor, element);
      const relativePath = editor.selection.anchor.path.slice(tablePath.length);
      const rowIdx = relativePath[0];
      const colIdx = relativePath[1];
      // 如果当前选区不在选中的行/列上，说明用户点击了其他单元格，取消选中
      if (selectedRowRef.current !== null && selectedRowRef.current !== rowIdx) {
        setSelectedRow(null);
      }
      if (selectedColRef.current !== null && selectedColRef.current !== colIdx) {
        setSelectedCol(null);
      }
    } catch {
      /* ignore */
    }
  }, [editor.selection, element, editor, isCursorInTable]);

  // 点击「表格之外」时取消行列选中与跨格选区。
  // 关键：wrapper 通常比 <table> 宽（横向滚动容器占满整行），
  // 所以「点表格右侧空白」仍然落在 wrapper 内 —— 不能只用 wrapper.contains 判断，
  // 否则会出现「点表格右边，选区一直不消失」。
  // 判定改成：只要不是点在 <table> 本体、也不是点在表格工具条/行列手柄等交互控件上，就清。
  // 右键菜单是 portal 到 body 的，单独放行：点「合并/上色」不能先把自己的目标范围清掉。
  useEffect(() => {
    const INTERACTIVE = [
      '[data-table-menu]',
      '[class*="colHeader"]',
      '[class*="rowHeader"]',
      '[class*="selectionToolbar"]',
      '[class*="toolbarBtn"]',
      '[class*="indicatorLine"]',
      '[class*="resizeHandle"]',
      '[class*="Highlight"]',
      '[class*="contextMenu"]',
      '[class*="hScroll"]',
    ].join(',');

    const handler = (e: MouseEvent) => {
      // 左键与右键都要清：右键点表格外（尤其表格右侧空白）时也应该收起选区，
      // 不能只认左键，否则右键空白后高亮会一直挂着。
      if (e.button !== 0 && e.button !== 2) return;
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest('[data-table-menu]')) return;

      const wrapper = wrapperRef.current;
      if (wrapper && wrapper.contains(target)) {
        // 点在表格本体（含单元格、表头）→ 交给单元格逻辑，不清
        if (target.closest('table')) return;
        // 点在工具条 / 行列手柄 / 拖拽指示线等交互控件 → 不清
        if (target.closest(INTERACTIVE)) return;
      }

      setSelectedRow(null);
      setSelectedCol(null);
      setCellRange(null);
      setHoveredRow(null);
      setHoveredCol(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [wrapperRef]);

  return {
    selectedRow,
    setSelectedRow,
    selectedCol,
    setSelectedCol,
    hoveredRow,
    setHoveredRow,
    hoveredCol,
    setHoveredCol,
    cellRange,
    setCellRange,
    headerRows,
    headerCols,
    rowIsHeader,
    colIsHeader,
    handleSelectRow,
    handleSelectCol,
    handleDeleteSelectedRow,
    handleDeleteSelectedCol,
    handleToggleHeaderRow,
    handleToggleHeaderCol,
    handleInsertRow,
    handleInsertColumn,
    handleWrapperMouseMove,
    handleWrapperMouseDown,
  };
};
