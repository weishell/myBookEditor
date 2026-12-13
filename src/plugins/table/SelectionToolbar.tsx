// 选中行/列时上方浮现的工具栏：插入行/列、删除、切换标题行/列。
import React from 'react';
import type { DotPosition } from './table-types';
import styles from './Table.module.less';

interface SelectionToolbarProps {
  selectedRow: number | null;
  selectedCol: number | null;
  rowDots: DotPosition[];
  colDots: DotPosition[];
  scrollLeft: number;
  rowIsHeader: boolean;
  colIsHeader: boolean;
  onInsertRow: (at: number, e: React.MouseEvent) => void;
  onInsertColumn: (at: number, e: React.MouseEvent) => void;
  onDeleteRow: () => void;
  onDeleteColumn: () => void;
  onToggleHeaderRow: () => void;
  onToggleHeaderCol: () => void;
}

export const SelectionToolbar: React.FC<SelectionToolbarProps> = ({
  selectedRow,
  selectedCol,
  rowDots,
  colDots,
  scrollLeft,
  rowIsHeader,
  colIsHeader,
  onInsertRow,
  onInsertColumn,
  onDeleteRow,
  onDeleteColumn,
  onToggleHeaderRow,
  onToggleHeaderCol,
}) => {
  if (selectedRow === null && selectedCol === null) return null;

  return (
    <div
      className={styles.selectionToolbar}
      contentEditable={false}
      style={{
        // 选中列时，按钮出现在该列上方居中（colDots 是内容坐标，工具栏在 wrapper 层须减 scrollLeft）
        ...(selectedCol !== null && colDots.length > selectedCol + 1
          ? {
              left:
                ((colDots[selectedCol]?.left || 0) + (colDots[selectedCol + 1]?.left || 0)) / 2 -
                scrollLeft,
              top: -36,
              transform: 'translateX(-50%)',
            }
          : {}),
        // 选中行时，按钮出现在该行左侧上方
        ...(selectedRow !== null && rowDots[selectedRow]
          ? {
              left: 0,
              top: rowDots[selectedRow].top - 36,
              transform: 'none',
            }
          : {}),
      }}
    >
      {selectedRow !== null && (
        <>
          <button
            className={styles.toolbarBtn}
            onClick={(e) => onInsertRow(selectedRow, e)}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              {/* 向上箭头 + 顶部 + 号 = 往上插行 */}
              <path d="M12 22V8M7 11l5-5 5 5M9 6h6M12 3v6" />
            </svg>
            <span>往上插行</span>
          </button>
          <button
            className={styles.toolbarBtn}
            onClick={(e) => onInsertRow(selectedRow + 1, e)}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              {/* 向下箭头 + 底部 + 号 = 往下插行 */}
              <path d="M12 2v14M7 13l5 5 5-5M9 18h6M12 15v6" />
            </svg>
            <span>往下插行</span>
          </button>
        </>
      )}
      {selectedRow !== null && (
        <button
          className={styles.toolbarBtn}
          onClick={onDeleteRow}
          onMouseDown={(e) => {
            // 关键：阻止浏览器原生 mousedown 改 document.selection / 抢焦点
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
          </svg>
          <span>删除行</span>
        </button>
      )}
      {selectedRow !== null && (
        <button
          className={styles.toolbarBtn}
          onClick={onToggleHeaderRow}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M4 5h16M4 12h16M4 19h10" />
          </svg>
          <span>{rowIsHeader ? '取消标题行' : '设为标题行'}</span>
        </button>
      )}
      {selectedCol !== null && (
        <>
          <button
            className={styles.toolbarBtn}
            onClick={(e) => onInsertColumn(selectedCol, e)}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              {/* 向左箭头 + 左侧 + 号 = 往左插列 */}
              <path d="M22 12H8M11 7l-5 5 5 5M6 9v6M3 12h6" />
            </svg>
            <span>往左插列</span>
          </button>
          <button
            className={styles.toolbarBtn}
            onClick={(e) => onInsertColumn(selectedCol + 1, e)}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              {/* 向右箭头 + 右侧 + 号 = 往右插列 */}
              <path d="M2 12h14M13 7l5 5-5 5M18 9v6M15 12h6" />
            </svg>
            <span>往右插列</span>
          </button>
        </>
      )}
      {selectedCol !== null && (
        <button
          className={styles.toolbarBtn}
          onClick={onDeleteColumn}
          onMouseDown={(e) => {
            // 关键：阻止浏览器原生 mousedown 改 document.selection / 抢焦点
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
          </svg>
          <span>删除列</span>
        </button>
      )}
      {selectedCol !== null && (
        <button
          className={styles.toolbarBtn}
          onClick={onToggleHeaderCol}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M5 4v16M12 4v16M19 4v16M3 6h18M3 12h18" />
          </svg>
          <span>{colIsHeader ? '取消标题列' : '设为标题列'}</span>
        </button>
      )}
    </div>
  );
};
