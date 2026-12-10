// 表格内所有高亮层：列宽拖拽指示线、hover/选中行列、跨格选区、整表选中。
import React from 'react';
import type { CellRange, DotPosition, TableSize } from './table-types';
import styles from './Table.module.less';

interface TableHighlightsProps {
  draggingCol: number | null;
  dragIndicatorX: number | null;
  tableSize: TableSize;
  hoveredRow: number | null;
  hoveredCol: number | null;
  selectedRow: number | null;
  selectedCol: number | null;
  rowDots: DotPosition[];
  colDots: DotPosition[];
  cellRange: CellRange | null;
  isWholeSelected: boolean;
}

export const TableHighlights: React.FC<TableHighlightsProps> = ({
  draggingCol,
  dragIndicatorX,
  tableSize,
  hoveredRow,
  hoveredCol,
  selectedRow,
  selectedCol,
  rowDots,
  colDots,
  cellRange,
  isWholeSelected,
}) => {
  // 拖拽指示线
  const resizeIndicatorLine =
    dragIndicatorX !== null && draggingCol !== null ? (
      <div
        className={styles.resizeIndicatorLine}
        style={{
          left: dragIndicatorX,
          top: 0,
          height: tableSize.height,
        }}
      />
    ) : null;

  // 拖拽列高亮
  const dragColHighlight =
    draggingCol !== null && colDots.length > draggingCol + 1 ? (
      <div
        className={styles.dragColHighlight}
        style={{
          left: colDots[draggingCol]?.left || 0,
          width: (colDots[draggingCol + 1]?.left || 0) - (colDots[draggingCol]?.left || 0),
          height: tableSize.height,
        }}
      />
    ) : null;

  // hover 预览高亮
  const hoverRowHighlight =
    hoveredRow !== null && selectedRow === null && rowDots.length > hoveredRow
      ? (() => {
          const top = rowDots[hoveredRow]?.top || 0;
          const bottom = rowDots[hoveredRow + 1]?.top || top;
          return (
            <div
              className={styles.hoverHighlight}
              style={{
                top,
                left: 0,
                width: tableSize.width,
                height: bottom - top,
              }}
            />
          );
        })()
      : null;

  const hoverColHighlight =
    hoveredCol !== null && selectedCol === null && colDots.length > hoveredCol + 1 ? (
      <div
        className={styles.hoverHighlight}
        style={{
          top: 0,
          left: colDots[hoveredCol]?.left || 0,
          width: (colDots[hoveredCol + 1]?.left || 0) - (colDots[hoveredCol]?.left || 0),
          height: tableSize.height,
        }}
      />
    ) : null;

  // 选中高亮
  const selectedRowHighlight =
    selectedRow !== null && rowDots.length > selectedRow
      ? (() => {
          const top = rowDots[selectedRow]?.top || 0;
          const bottom = rowDots[selectedRow + 1]?.top || top;
          return (
            <div
              className={styles.selectedHighlight}
              style={{
                top,
                left: 0,
                width: tableSize.width,
                height: bottom - top,
              }}
            />
          );
        })()
      : null;

  const selectedColHighlight =
    selectedCol !== null && colDots.length > selectedCol + 1 ? (
      <div
        className={styles.selectedHighlight}
        style={{
          top: 0,
          left: colDots[selectedCol]?.left || 0,
          width: (colDots[selectedCol + 1]?.left || 0) - (colDots[selectedCol]?.left || 0),
          height: tableSize.height,
        }}
      />
    ) : null;

  // 跨单元格拖拽选中的矩形高亮（整格选中，便于合并/拆分）
  // 高亮的显示不能依赖 rowDots/colDots 的「长度守卫」：
  // 几何测量是异步的（useLayoutEffect + rAF 重试），一旦测量落后于 cellRange 一个渲染周期，
  // 长度守卫就让高亮整块消失，表现为「框选后松手选区没了」（数据其实还在）。
  // 改为索引夹紧：只要 cellRange 在就一定渲染，越界时退化为可用边界。
  const cellRangeHighlight =
    cellRange !== null && rowDots.length >= 2 && colDots.length >= 2
      ? (() => {
          const clampIdx = (v: number, len: number) => Math.max(0, Math.min(v, len - 1));
          const rMin = clampIdx(Math.min(cellRange.r0, cellRange.r1), rowDots.length);
          const rMax = clampIdx(Math.max(cellRange.r0, cellRange.r1) + 1, rowDots.length);
          const cMin = clampIdx(Math.min(cellRange.c0, cellRange.c1), colDots.length);
          const cMax = clampIdx(Math.max(cellRange.c0, cellRange.c1) + 1, colDots.length);
          const top = rowDots[rMin]?.top ?? 0;
          const bottom = rowDots[rMax]?.top ?? top;
          const left = colDots[cMin]?.left ?? 0;
          const right = colDots[cMax]?.left ?? left;
          return (
            <div
              className={styles.cellRangeHighlight}
              style={{
                top,
                left,
                width: Math.max(0, right - left),
                height: Math.max(0, bottom - top),
              }}
            />
          );
        })()
      : null;

  return (
    <>
      {resizeIndicatorLine}
      {dragColHighlight}
      {hoverRowHighlight}
      {hoverColHighlight}
      {selectedRowHighlight}
      {selectedColHighlight}
      {cellRangeHighlight}

      {/* 整表选中（跨表格选区吸附 / Backspace 选中整表）：全表覆盖高亮 */}
      {isWholeSelected &&
        (() => {
          const top = rowDots[0]?.top ?? 0;
          const bottom = rowDots.length > 0 ? rowDots[rowDots.length - 1].top : tableSize.height;
          const left = colDots[0]?.left ?? 0;
          const right = colDots.length > 0 ? colDots[colDots.length - 1].left : tableSize.width;
          const width = Math.max(0, right - left);
          const height = Math.max(0, bottom - top);
          if (width <= 0 || height <= 0) return null;
          return <div className={styles.cellRangeHighlight} style={{ top, left, width, height }} />;
        })()}
    </>
  );
};
