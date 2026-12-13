// 表格尺寸 / 分栏数量选择器（飞书风二级浮层的内容）。
// 只负责「选多大」，真正的插入由调用方通过 onPick 处理。
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './BlockTypePicker.module.less';

const GRID_ROWS = 8;
const GRID_COLS = 8;

interface TableSizePickerProps {
  onPick: (rows: number, cols: number) => void;
}

/** 8×8 网格：悬停高亮左上角矩形，点击按行列数插入 */
export const TableSizePicker: React.FC<TableSizePickerProps> = ({ onPick }) => {
  const { t } = useTranslation();
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null);
  const rows = (hover?.row ?? 2) + 1;
  const cols = (hover?.col ?? 2) + 1;

  return (
    <div className={styles.sizePanel}>
      <div className={styles.sizeLabel}>
        {rows} × {cols} {t('blockPicker.table')}
      </div>
      <div className={styles.sizeGrid} onMouseLeave={() => setHover(null)}>
        {Array.from({ length: GRID_ROWS * GRID_COLS }, (_, i) => {
          const row = Math.floor(i / GRID_COLS);
          const col = i % GRID_COLS;
          const active = hover !== null && row <= hover.row && col <= hover.col;
          return (
            <button
              key={i}
              type="button"
              className={`${styles.sizeCell} ${active ? styles.sizeCellActive : ''}`}
              aria-label={`${row + 1} × ${col + 1}`}
              onMouseEnter={() => setHover({ row, col })}
              onClick={() => onPick(row + 1, col + 1)}
            />
          );
        })}
      </div>
    </div>
  );
};

const COLUMN_PRESETS = [2, 3, 4, 5];

interface ColumnCountPickerProps {
  onPick: (columns: number) => void;
}

/** 2~5 栏预览：点击即插入对应栏数 */
export const ColumnCountPicker: React.FC<ColumnCountPickerProps> = ({ onPick }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.sizePanel}>
      <div className={styles.sizeLabel}>{t('blockPicker.columnCount')}</div>
      <div className={styles.columnPicker}>
        {COLUMN_PRESETS.map((count) => (
          <button
            key={count}
            type="button"
            className={styles.columnPreset}
            onClick={() => onPick(count)}
            title={t('blockPicker.columnCountTitle', { n: count })}
          >
            <div className={styles.columnPreview}>
              {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.columnPreviewBar} />
              ))}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
