// 文本块的格式设置区：段落自动缩进、对齐/缩进、字体、颜色。
import React from 'react';
import { Popover } from 'antd';
import { MAX_INDENT } from '@/utils/indent';
import type { TextAlignValue } from '@/utils/alignment';
import FontPicker from '@/components/FontPicker';
import { ColorPickerPanel } from '@/components/ColorPicker';
import AlignIndentPanel from '@/components/AlignIndentPanel';
import { DropletIcon, FirstLineIndentIcon, IndentAlignIcon } from '@/components/icons/lineIcons';
import styles from './ContextMenu.module.less';

interface TextFormatPanelsProps {
  isTextualBlock: boolean;
  showAutoIndent: boolean;
  isTextFormatable: boolean;
  currentAlign: TextAlignValue | undefined;
  currentIndent: number;
  autoIndentOn: boolean;
  indentOpen: boolean;
  fontOpen: boolean;
  colorOpen: boolean;
  setIndentOpen: (open: boolean) => void;
  setFontOpen: (open: boolean) => void;
  setColorOpen: (open: boolean) => void;
  setHoveringMenu: (hovering: boolean) => void;
  onToggleAutoIndent: () => void;
  onAlign: (align: TextAlignValue) => void;
  onIndentChange: (delta: number) => void;
  onFontChange: (fontFamily: string) => void;
  onTextColorChange: (color: string | null) => void;
  onBackgroundColorChange: (color: string | null) => void;
  t: (key: string) => string;
}

export const TextFormatPanels: React.FC<TextFormatPanelsProps> = ({
  isTextualBlock,
  showAutoIndent,
  isTextFormatable,
  currentAlign,
  currentIndent,
  autoIndentOn,
  indentOpen,
  fontOpen,
  colorOpen,
  setIndentOpen,
  setFontOpen,
  setColorOpen,
  setHoveringMenu,
  onToggleAutoIndent,
  onAlign,
  onIndentChange,
  onFontChange,
  onTextColorChange,
  onBackgroundColorChange,
  t,
}) => {
  if (!isTextualBlock) return null;

  return (
    <>
      {/* 段落自动缩进：开启后首行缩进两字，并忽略其他缩进 */}
      {showAutoIndent && (
        <button
          className={`${styles.btnAction} ${autoIndentOn ? styles.btnActionActive : ''}`}
          title="开启后首行缩进两字，并忽略其他缩进；关闭后恢复原有缩进"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleAutoIndent();
          }}
        >
          <span className={styles.actionIcon}>
            <FirstLineIndentIcon size={16} />
          </span>
          <span>段落自动缩进</span>
          <span className={`${styles.actionSwitch} ${autoIndentOn ? styles.actionSwitchOn : ''}`} />
        </button>
      )}
      <Popover
        open={indentOpen}
        onOpenChange={(open) => {
          setIndentOpen(open);
          setHoveringMenu(open);
        }}
        overlayInnerStyle={{ padding: 0 }}
        content={
          <div
            className={styles.alignFlyout}
            onMouseEnter={() => setHoveringMenu(true)}
            onMouseLeave={() => setHoveringMenu(false)}
          >
            <AlignIndentPanel
              disabled={!isTextFormatable}
              align={currentAlign}
              indent={currentIndent}
              maxIndent={MAX_INDENT}
              onAlign={onAlign}
              onIndentChange={onIndentChange}
            />
          </div>
        }
        trigger="click"
        placement="right"
      >
        <button
          className={`${styles.btnAction} ${indentOpen ? styles.btnActionActive : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setIndentOpen(!indentOpen);
            setHoveringMenu(true);
          }}
        >
          <span className={styles.actionIcon}>
            <IndentAlignIcon size={16} />
          </span>
          <span>{t('blockMenu.indentAlign')}</span>
          <span className={styles.actionArrow}>{indentOpen ? '⌄' : '›'}</span>
        </button>
      </Popover>
      <Popover
        open={fontOpen}
        onOpenChange={(open) => {
          setFontOpen(open);
          setHoveringMenu(open);
        }}
        content={
          <div
            onMouseEnter={() => setHoveringMenu(true)}
            onMouseLeave={() => setHoveringMenu(false)}
          >
            <FontPicker onFontChange={onFontChange} />
          </div>
        }
        trigger="click"
        placement="right"
      >
        <button
          className={`${styles.btnAction} ${fontOpen ? styles.btnActionActive : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setFontOpen(!fontOpen);
            setHoveringMenu(true);
          }}
        >
          <span className={styles.actionIcon}>Aa</span>
          <span>{t('blockMenu.font')}</span>
          <span className={styles.actionArrow}>{fontOpen ? '⌄' : '›'}</span>
        </button>
      </Popover>
      <Popover
        open={colorOpen}
        onOpenChange={(open) => {
          setColorOpen(open);
          setHoveringMenu(open);
        }}
        // 让 ColorPickerPanel 自己控制内边距（embedded 模式下无自带外观）
        overlayInnerStyle={{ padding: 0 }}
        content={
          <div
            className={styles.colorFlyout}
            onMouseEnter={() => setHoveringMenu(true)}
            onMouseLeave={() => setHoveringMenu(false)}
          >
            <ColorPickerPanel
              embedded
              onTextColorChange={onTextColorChange}
              onBackgroundColorChange={onBackgroundColorChange}
            />
          </div>
        }
        trigger="click"
        placement="right"
      >
        <button
          className={`${styles.btnAction} ${colorOpen ? styles.btnActionActive : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setColorOpen(!colorOpen);
            setHoveringMenu(true);
          }}
        >
          <span className={styles.actionIcon}>
            <DropletIcon size={16} />
          </span>
          <span>{t('blockMenu.color')}</span>
          <span className={styles.actionArrow}>{colorOpen ? '⌄' : '›'}</span>
        </button>
      </Popover>
    </>
  );
};
