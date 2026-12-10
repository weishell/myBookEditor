// 表格行列头（点击选中行/列）、列头视觉条与列宽拖拽手柄。
import React from 'react';
import type { DotPosition, TableSize } from './table-types';
import styles from './Table.module.less';

interface TableHeadersProps {
  showDots: boolean;
  rowCount: number;
  colCount: number;
  rowDots: DotPosition[];
  colDots: DotPosition[];
  colLayouts: Array<{ left: number; width: number }>;
  tableSize: TableSize;
  selectedRow: number | null;
  selectedCol: number | null;
  hoveredCol: number | null;
  draggingCol: number | null;
  onSelectRow: (rowIndex: number, e: React.MouseEvent) => void;
  onSelectCol: (colIndex: number, e: React.MouseEvent) => void;
  onResizeStart: (colIndex: number, e: React.MouseEvent) => void;
  onWrapperEnter: () => void;
  onWrapperLeave: () => void;
  onHoverRow: (rowIndex: number | null) => void;
  onHoverCol: (colIndex: number | null) => void;
}

export const TableHeaders: React.FC<TableHeadersProps> = ({
  showDots,
  rowCount,
  colCount,
  rowDots,
  colDots,
  colLayouts,
  tableSize,
  selectedRow,
  selectedCol,
  hoveredCol,
  draggingCol,
  onSelectRow,
  onSelectCol,
  onResizeStart,
  onWrapperEnter,
  onWrapperLeave,
  onHoverRow,
  onHoverCol,
}) => {
  if (!showDots) return null;

  return (
    <>
      {/* 行头选择区（跟随单元格） */}
      {Array.from({ length: rowCount }, (_, i) => {
        const top = rowDots[i]?.top || 0;
        const bottom = rowDots[i + 1]?.top || top;
        return (
          <div
            key={`row-header-${i}`}
            contentEditable={false}
            className={`${styles.rowHeader} ${selectedRow === i ? styles.rowHeaderSelected : ''}`}
            style={{
              top,
              left: colDots[0]?.left || 0,
              height: bottom - top,
            }}
            onClick={(e) => onSelectRow(i, e)}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onMouseEnter={() => {
              onWrapperEnter();
              onHoverRow(i);
            }}
            onMouseLeave={() => {
              onWrapperLeave();
              onHoverRow(null);
            }}
          />
        );
      })}

      {/* 列头视觉条 — 从 Slate 数据计算位置，零 DOM 测量 */}
      {colLayouts.map((layout, i) => (
        <div
          key={`col-header-${i}`}
          contentEditable={false}
          className={`${styles.colHeader} ${selectedCol === i ? styles.colHeaderSelected : ''} ${hoveredCol === i && selectedCol === null ? styles.colHeaderHovered : ''}`}
          style={{
            top: 0,
            left: layout.left,
            width: layout.width,
            pointerEvents: 'auto',
          }}
          onClick={(e) => {
            e.stopPropagation();
            onSelectCol(i, e);
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseEnter={() => {
            onWrapperEnter();
            onHoverCol(i);
          }}
          onMouseLeave={() => {
            onWrapperLeave();
            onHoverCol(null);
          }}
        />
      ))}

      {/* 拖拽手柄 */}
      {Array.from({ length: colCount }, (_, i) => {
        const rightEdge = colDots[i + 1];
        if (!rightEdge) return null;
        return (
          <div
            key={`resize-${i}`}
            contentEditable={false}
            className={`${styles.resizeHandle} ${draggingCol === i ? styles.resizeHandleActive : ''}`}
            style={{
              left: rightEdge.left,
              top: 0,
              height: tableSize.height,
            }}
            onMouseDown={(e) => onResizeStart(i, e)}
            onMouseEnter={onWrapperEnter}
            onMouseLeave={onWrapperLeave}
          />
        );
      })}
    </>
  );
};
