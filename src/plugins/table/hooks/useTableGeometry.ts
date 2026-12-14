// 表格几何测量：DOM 实测 rowDots/colDots/tableSize/scrollLeft，并提供视口坐标 → 逻辑格命中。
import { useState, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import type { RefObject } from 'react';
import type { DotPosition, TableSize } from '../table-types';

interface Params {
  wrapperRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
  tableRef: RefObject<HTMLTableElement | null>;
  rowCount: number;
  colCount: number;
  colWidths: number[];
  colWidthsKey: string;
}

export const useTableGeometry = ({
  wrapperRef,
  scrollRef,
  tableRef,
  rowCount,
  colCount,
  colWidths,
  colWidthsKey,
}: Params) => {
  const [rowDots, setRowDots] = useState<DotPosition[]>([]);
  const [colDots, setColDots] = useState<DotPosition[]>([]);
  const [tableSize, setTableSize] = useState<TableSize>({ width: 0, height: 0 });
  // 横向滚动偏移：colDots 是「内容坐标」，wrapper 层浮层（工具栏）要减去它换算回视口坐标
  const [scrollLeft, setScrollLeft] = useState(0);

  // 用 ref 存储测量数据，避免拖拽回调的依赖问题
  const colDotsRef = useRef(colDots);
  colDotsRef.current = colDots;
  const rowDotsRef = useRef(rowDots);
  rowDotsRef.current = rowDots;

  // ============ 测量 DOM 位置 ============
  useLayoutEffect(() => {
    let rafId: number;
    let retryCount = 0;
    const maxRetries = 5;

    const measure = () => {
      if (!tableRef.current || !wrapperRef.current) return;

      const wrapperRect = wrapperRef.current.getBoundingClientRect();
      const tableRect = tableRef.current.getBoundingClientRect();
      // 关键：colDots/rowDots 存「内容坐标」（相对滚动内容左上角），
      // 因为所有跟随表格的浮层都渲染在 scrollContainer 内部、随内容滚动。
      // getBoundingClientRect 是视口坐标，须加回滚动偏移。
      const scroller = scrollRef.current;
      const scrollOffX = scroller ? scroller.scrollLeft : 0;
      const scrollOffY = scroller ? scroller.scrollTop : 0;
      const rows = tableRef.current.querySelectorAll('tr');
      if (rows.length === 0) {
        if (retryCount < maxRetries) {
          retryCount++;
          rafId = requestAnimationFrame(measure);
        }
        return;
      }

      // 使用 table.rows[0].cells 标准 API，最可靠
      const firstRow = tableRef.current.rows[0];
      if (!firstRow || firstRow.cells.length === 0) {
        if (retryCount < maxRetries) {
          retryCount++;
          rafId = requestAnimationFrame(measure);
        }
        return;
      }

      setTableSize({
        width: tableRect.width,
        height: tableRect.height,
      });

      const newRowDots: DotPosition[] = [];
      for (let i = 0; i <= rows.length; i++) {
        if (i === 0) {
          const rect = rows[0].getBoundingClientRect();
          newRowDots.push({ top: rect.top - wrapperRect.top + scrollOffY, left: 0 });
        } else if (i === rows.length) {
          const rect = rows[rows.length - 1].getBoundingClientRect();
          newRowDots.push({ top: rect.bottom - wrapperRect.top + scrollOffY, left: 0 });
        } else {
          const prevRect = rows[i - 1].getBoundingClientRect();
          const currRect = rows[i].getBoundingClientRect();
          const midY = (prevRect.bottom + currRect.top) / 2;
          newRowDots.push({ top: midY - wrapperRect.top + scrollOffY, left: 0 });
        }
      }
      setRowDots(newRowDots);

      // 计算 colDots —— 基于逻辑列宽（colWidths），合并后仍与逻辑列对齐。
      // 旧方案用首行物理 cell 边界，合并后物理格数 < 逻辑列数，导致选区/上色/高亮列偏移。
      const newColDots: DotPosition[] = [];
      if (colWidths.length > 0) {
        const tableLeft = tableRect.left - wrapperRect.left + scrollOffX;
        let cumLeft = tableLeft;
        newColDots.push({ top: 0, left: cumLeft });
        for (const w of colWidths) {
          cumLeft += w;
          newColDots.push({ top: 0, left: cumLeft });
        }
      } else {
        const cells = firstRow.cells;
        for (let i = 0; i <= cells.length; i++) {
          if (i === 0) {
            const rect = (cells[0] as HTMLElement).getBoundingClientRect();
            newColDots.push({ top: 0, left: rect.left - wrapperRect.left + scrollOffX });
          } else if (i === cells.length) {
            const rect = (cells[cells.length - 1] as HTMLElement).getBoundingClientRect();
            newColDots.push({ top: 0, left: rect.right - wrapperRect.left + scrollOffX });
          } else {
            const rect = (cells[i] as HTMLElement).getBoundingClientRect();
            newColDots.push({ top: 0, left: rect.left - wrapperRect.left + scrollOffX });
          }
        }
      }
      setColDots(newColDots);
    };

    measure();

    // 滚动时内容坐标不变（浮层在容器内随内容滚动），无需重测；
    // 仅同步 scrollLeft，供 wrapper 层的工具栏换算位置。
    const handleScroll = () => {
      if (scrollRef.current) {
        setScrollLeft(scrollRef.current.scrollLeft);
      }
    };

    const scrollEl = scrollRef.current;
    if (scrollEl) {
      scrollEl.addEventListener('scroll', handleScroll, { passive: true });
    }
    window.addEventListener('resize', measure);

    // 尺寸变化由 ResizeObserver 兜底重测。
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && tableRef.current) {
      ro = new ResizeObserver(() => measure());
      ro.observe(tableRef.current);
      if (wrapperRef.current) ro.observe(wrapperRef.current);
    }

    return () => {
      cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      if (scrollEl) {
        scrollEl.removeEventListener('scroll', handleScroll);
      }
      window.removeEventListener('resize', measure);
    };
    // 关键：不再依赖 children。children 每次渲染都是新引用，会让 effect 每次渲染都重跑，
    // 从而 cancelAnimationFrame 掉上一次的 rAF 重试 —— 帧率跟不上时测量永远排不上队，
    // rowDots/colDots 长期为空 → getCellFromPoint 恒 null → 拖选永不接管、合并入口恒灰。
    // 尺寸/行列/列宽变化已分别由 ResizeObserver、rowCount/colCount、colWidthsKey 覆盖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowCount, colCount, colWidthsKey]);

  // 列几何：由 DOM 实测 colDots 派生（已随横向滚动重测），保证浮层与真实列对齐
  const colLayouts: Array<{ left: number; width: number }> = useMemo(() => {
    const out: Array<{ left: number; width: number }> = [];
    for (let i = 0; i < colDots.length - 1; i++) {
      out.push({
        left: colDots[i].left,
        width: Math.max(0, colDots[i + 1].left - colDots[i].left),
      });
    }
    return out;
  }, [colDots]);

  // 跨格选中：把视口坐标换算成「内容坐标」，再对照 colDots/rowDots 命中行列。
  // 用纯几何而非 elementFromPoint/DOM 属性，天然免疫 docbar 等悬浮覆盖层，锚点和移动保持一致。
  const getCellFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return null;
      const scroller = scrollRef.current;
      const wrapperRect = wrapper.getBoundingClientRect();
      const scrollTop = scroller ? scroller.scrollTop : 0;
      const scrollLeft = scroller ? scroller.scrollLeft : 0;
      const cy = clientY - wrapperRect.top + scrollTop;
      const cx = clientX - wrapperRect.left + scrollLeft;
      const rd = rowDotsRef.current;
      const cd = colDotsRef.current;

      // wrapper 是横向滚动容器、通常比 <table> 宽，表格右下侧有大片空白。
      // 先做严格越界判定：点在表格右边缘之外 / 下边缘之外，一律不算命中单元格，
      // 否则下面「贴边兜底」的 clamp 会把空白处误判成最后一行/最后一列
      // ——表现就是「点表格右侧空白仍弹表格右键菜单、选区不消失」。
      if (cd.length >= 2 && cx > cd[cd.length - 1].left) return null;
      if (rd.length >= 2 && cy > rd[rd.length - 1].top) return null;

      let row = -1;
      for (let i = 0; i < rd.length - 1; i++) {
        if (cy >= rd[i].top && cy < rd[i + 1].top) {
          row = i;
          break;
        }
      }
      if (row === -1 && rd.length >= 2 && cy >= rd[rd.length - 2].top - 0.5) {
        row = rd.length - 2; // 命中最后一行
      }

      let col = -1;
      for (let i = 0; i < cd.length - 1; i++) {
        if (cx >= cd[i].left && cx < cd[i + 1].left) {
          col = i;
          break;
        }
      }
      if (col === -1 && cd.length >= 2 && cx >= cd[cd.length - 2].left - 0.5) {
        col = cd.length - 2;
      }

      if (row >= 0 && col >= 0) return { row, col };

      // 兜底：rowDots/colDots 由 useLayoutEffect + rAF 异步测得，该 effect 依赖 children、
      // 每次渲染都会重跑并取消上一次 rAF，帧率跟不上时测量可能长期不可用（rd.length===0），
      // 此时纯几何换算恒返回 null → 拖选永不接管、moved 恒 false → 合并单元格入口恒灰。
      // 这里改用 DOM 直接反推行列，不依赖任何测量结果。
      try {
        const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
        const cellEl = el?.closest?.('td, th') as HTMLElement | null;
        if (cellEl && wrapper.contains(cellEl)) {
          const tr = cellEl.closest('tr');
          const tableEl = cellEl.closest('table');
          if (tr && tableEl) {
            const r = Array.prototype.indexOf.call(tableEl.rows, tr);
            const logical = cellEl.getAttribute('data-logical-col');
            const c =
              logical !== null ? Number(logical) : Array.prototype.indexOf.call(tr.cells, cellEl);
            if (r >= 0 && c >= 0 && Number.isFinite(c)) return { row: r, col: c };
          }
        }
      } catch {
        /* ignore */
      }
      return null;
    },
    [wrapperRef, scrollRef],
  );

  return {
    rowDots,
    colDots,
    tableSize,
    scrollLeft,
    rowDotsRef,
    colDotsRef,
    colLayouts,
    getCellFromPoint,
  };
};
