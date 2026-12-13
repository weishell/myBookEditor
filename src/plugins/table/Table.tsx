import React, { useCallback, useRef, useEffect } from 'react';
import type { RenderElementProps } from 'slate-react';
import { useSlateStatic } from 'slate-react';
import type { CustomElement } from '@/core/types';
import type { TableAttrs } from './table-operations';
import { TableContextMenu } from './TableContextMenu';
import { useTheme } from '@/context/ThemeContext';
import { useWholeBlockSelected } from '@/utils/whole-block-selection';
import { getTableLayout, resolveBorderColor } from './table-derived';
import { useTableGeometry } from './hooks/useTableGeometry';
import { useFloatingHScroll } from './hooks/useFloatingHScroll';
import { useTableDots } from './hooks/useTableDots';
import { useTableSelection } from './hooks/useTableSelection';
import { useColumnResize } from './hooks/useColumnResize';
import { useTableMenu } from './hooks/useTableMenu';
import { useTableCaretGuard } from './hooks/useTableCaretGuard';
import { SelectionToolbar } from './SelectionToolbar';
import { TableHeaders } from './TableHeaders';
import { TableHighlights } from './TableHighlights';
import { FloatingHScrollBar } from './FloatingHScrollBar';
import styles from './Table.module.less';

interface TableProps extends RenderElementProps {
  pluginId?: string;
  element: CustomElement;
}

export const Table: React.FC<TableProps> = ({ attributes, children, element }) => {
  const { ref: slateRef, ...otherAttributes } = attributes as {
    ref?: React.RefCallback<HTMLDivElement>;
  };
  const editor = useSlateStatic();
  const { isDarkMode } = useTheme();

  // 整表选中：选区完整覆盖整表时命中（withBlockSelection 的跨表格吸附、
  // Backspace 在表格下方块首选中整表、从表格外一路划到表格内都会命中）。
  // 判定集中在 utils/whole-block-selection，与 withDelete 的删除逻辑同源。
  const isWholeSelected = useWholeBlockSelected();

  const wrapperRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const slateDivRef = useRef<HTMLDivElement | null>(null);

  const attrs = element.attrs as TableAttrs;
  const { borderColor: rawBorderColor = '#d9d9d9', borderWidth = '1px' } = attrs || {};
  const borderColor = resolveBorderColor(rawBorderColor, isDarkMode);

  // 行/列数、列宽均由 Slate 数据派生（见 table-derived 中的兼容性说明）
  const { rowCount, colCount, colWidths, totalWidth, colWidthsKey } = getTableLayout(
    element,
    children,
  );

  // 几何测量 + 视口坐标命中
  const { rowDots, colDots, tableSize, scrollLeft, colDotsRef, colLayouts, getCellFromPoint } =
    useTableGeometry({
      wrapperRef,
      scrollRef,
      tableRef,
      rowCount,
      colCount,
      colWidths,
      colWidthsKey,
    });

  // 悬浮横向滚动条
  const {
    hScrollVisible,
    hScrollRect,
    hScrollThumbRef,
    hsNativeVisible,
    showHScroll,
    hideHScroll,
  } = useFloatingHScroll(scrollRef);

  // 行列圆点显隐 / 常驻
  const {
    showDots,
    setShowDots,
    isPinned,
    setIsPinned,
    isCursorInTable,
    handleMouseEnter,
    handleMouseLeave,
    pinDots,
  } = useTableDots(editor, element);

  // 跨格拖选 / 行列选中 / hover
  const selection = useTableSelection({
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
  });
  const {
    selectedRow,
    setSelectedRow,
    selectedCol,
    setSelectedCol,
    hoveredRow,
    hoveredCol,
    setHoveredRow,
    setHoveredCol,
    cellRange,
    setCellRange,
    headerRows,
    headerCols,
    rowIsHeader,
    colIsHeader,
    handleSelectRow,
    handleSelectCol,
    handleInsertRow,
    handleInsertColumn,
    handleDeleteSelectedRow,
    handleDeleteSelectedCol,
    handleToggleHeaderRow,
    handleToggleHeaderCol,
    handleWrapperMouseMove,
    handleWrapperMouseDown,
  } = selection;

  // 列宽拖拽
  const { draggingCol, dragIndicatorX, handleResizeStart } = useColumnResize({
    editor,
    element,
    tableRef,
    wrapperRef,
    colWidths,
    colDotsRef,
  });

  // 右键菜单
  const {
    menuVisible,
    menuPosition,
    menuInfo,
    handleContextMenu,
    handleCloseMenu,
    handleMenuAction,
  } = useTableMenu({
    editor,
    element,
    getCellFromPoint,
    cellRange,
    selectedRow,
    selectedCol,
    setCellRange,
    setSelectedRow,
    setSelectedCol,
  });

  // 光标守卫：拦截装饰区默认行为并兜底清空非法光标
  useTableCaretGuard(wrapperRef);

  // 点击外部时清除所有状态
  useEffect(() => {
    if (!isPinned) return;
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsPinned(false);
        setShowDots(false);
        setSelectedRow(null);
        setSelectedCol(null);
        setCellRange(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, [isPinned, setIsPinned, setShowDots, setSelectedRow, setSelectedCol, setCellRange]);

  // 合并 Slate ref 和本地 ref
  const setSlateDivRef = useCallback(
    (el: HTMLDivElement | null) => {
      slateDivRef.current = el;
      if (typeof slateRef === 'function') {
        slateRef(el);
      }
    },
    [slateRef],
  );

  // 渲染时实时判断横向溢出与滚动边界（替代异步 state，保证 hover 表格必现滚动条/阴影）
  const hsScroller = scrollRef.current;
  const overflowNow = !!hsScroller && hsScroller.scrollWidth > hsScroller.clientWidth + 1;
  const hsMax = hsScroller ? hsScroller.scrollWidth - hsScroller.clientWidth : 0;
  const hsAtRight = hsScroller ? hsScroller.scrollLeft >= hsMax - 1 : true;
  const hsAtLeft = hsScroller ? hsScroller.scrollLeft > 1 : false;

  return (
    <div
      ref={wrapperRef}
      className={styles.wrapper}
      onContextMenu={handleContextMenu}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onMouseMove={handleWrapperMouseMove}
      onMouseDown={handleWrapperMouseDown}
    >
      {/* 1) wrapper 层级浮层：不随表格横向滚动、不挤宽页面 */}
      <SelectionToolbar
        selectedRow={selectedRow}
        selectedCol={selectedCol}
        rowDots={rowDots}
        colDots={colDots}
        scrollLeft={scrollLeft}
        rowIsHeader={rowIsHeader}
        colIsHeader={colIsHeader}
        onInsertRow={handleInsertRow}
        onInsertColumn={handleInsertColumn}
        onDeleteRow={handleDeleteSelectedRow}
        onDeleteColumn={handleDeleteSelectedCol}
        onToggleHeaderRow={handleToggleHeaderRow}
        onToggleHeaderCol={handleToggleHeaderCol}
      />

      {/* 横向滚动容器 —— 所有"跟随表格内容横向滚动"的浮层都搬到这里：
          row/col headers、resize handle、selection highlight、indicator、tooltip 等。
          关键：把它们放在 scrollContainer 里后，wrapper 就不再被绝对定位浮层撑宽，
          页面不会出现横向滚动条；表格列超出视口时由本容器自己出横向滚动条。
          横向滚动时这些浮层也会跟着一起移，"左侧点停留不变"的 bug 一并修掉。 */}
      <div
        ref={scrollRef}
        className={styles.scrollContainer}
        onMouseEnter={showHScroll}
        onMouseLeave={hideHScroll}
      >
        <TableHeaders
          showDots={showDots}
          rowCount={rowCount}
          colCount={colCount}
          rowDots={rowDots}
          colDots={colDots}
          colLayouts={colLayouts}
          tableSize={tableSize}
          selectedRow={selectedRow}
          selectedCol={selectedCol}
          hoveredCol={hoveredCol}
          draggingCol={draggingCol}
          onSelectRow={handleSelectRow}
          onSelectCol={handleSelectCol}
          onResizeStart={handleResizeStart}
          onWrapperEnter={handleMouseEnter}
          onWrapperLeave={handleMouseLeave}
          onHoverRow={setHoveredRow}
          onHoverCol={setHoveredCol}
        />

        <TableHighlights
          draggingCol={draggingCol}
          dragIndicatorX={dragIndicatorX}
          tableSize={tableSize}
          hoveredRow={hoveredRow}
          hoveredCol={hoveredCol}
          selectedRow={selectedRow}
          selectedCol={selectedCol}
          rowDots={rowDots}
          colDots={colDots}
          cellRange={cellRange}
          isWholeSelected={isWholeSelected}
        />

        <div
          ref={setSlateDivRef}
          {...otherAttributes}
          data-plugin-id={element.id}
          data-block-type={element.type}
          data-block-attrs={element.attrs ? JSON.stringify(element.attrs) : undefined}
        >
          <table
            ref={tableRef}
            key={`${headerRows.join(',')}|${headerCols.join(',')}`}
            className={isWholeSelected ? `${styles.table} ${styles.wholeSelected}` : styles.table}
            style={{
              border: `${borderWidth} solid ${borderColor}`,
              width: totalWidth > 0 ? `${totalWidth}px` : undefined,
            }}
          >
            {colWidths.length > 0 && (
              <colgroup>
                {colWidths.map((w, i) => (
                  <col key={i} style={{ width: `${w}px` }} />
                ))}
              </colgroup>
            )}
            <tbody>
              {React.Children.map(children, (child, rowIndex) => {
                if (!React.isValidElement(child)) return child;
                return React.cloneElement(child as React.ReactElement<{ rowIndex?: number }>, {
                  rowIndex,
                });
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 悬浮横向滚动条：渲染时实时判断是否存在横向溢出（不再依赖异步检测，
          保证 hover 表格一定能出现）；且仅在原生横向滚动条不可见（表格底部滚出视口）时才接管，
          平时表格底部在可视区内则完全隐藏、沿用原生滚动条 */}
      {hScrollVisible && overflowNow && !hsNativeVisible && (
        <div
          className={styles.hScrollOverlay}
          style={{ left: hScrollRect.left, top: hScrollRect.top, width: hScrollRect.width }}
          onMouseEnter={showHScroll}
          onMouseLeave={hideHScroll}
        >
          <FloatingHScrollBar
            scrollRef={scrollRef}
            thumbRef={hScrollThumbRef}
            onScrubStart={showHScroll}
          />
        </div>
      )}

      {/* 左右缘渐变阴影：有溢出未到尽头且原生滚动条不可见时提示「还有更多列」 */}
      {overflowNow && hScrollVisible && !hsNativeVisible && !hsAtRight && (
        <div
          className={styles.hScrollRightShadow}
          style={{
            left: hScrollRect.left + hScrollRect.width - 10,
            top: hScrollRect.top,
            height: Math.min(hScrollRect.height, window.innerHeight - hScrollRect.top),
          }}
        />
      )}
      {overflowNow && hScrollVisible && !hsNativeVisible && hsAtLeft && (
        <div
          className={styles.hScrollLeftShadow}
          style={{
            left: hScrollRect.left,
            top: hScrollRect.top,
            height: Math.min(hScrollRect.height, window.innerHeight - hScrollRect.top),
          }}
        />
      )}

      <TableContextMenu
        visible={menuVisible}
        position={menuPosition}
        onClose={handleCloseMenu}
        hasRange={menuInfo.hasRange}
        isMerged={menuInfo.isMerged}
        cellBg={menuInfo.cellBg}
        rowBg={menuInfo.rowBg}
        borderColor={rawBorderColor}
        onAction={handleMenuAction}
      />
    </div>
  );
};

export type { TableProps };
