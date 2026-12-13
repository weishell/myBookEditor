// 正文水印：在编辑器纸面上平铺半透明的 book-editor
//
// 用 SVG pattern 而不是重复的 div：纸面高度随正文增长，
// pattern 会自动铺满整个容器，不需要在滚动/输入时重新计算位置。
import { useWatermarkEnabled } from './store';
import styles from './Watermark.module.less';

const PATTERN_ID = 'book-editor-watermark-pattern';
const WATERMARK_TEXT = 'book-editor';

export function Watermark() {
  const enabled = useWatermarkEnabled();
  if (!enabled) return null;

  return (
    <div className={styles.layer} aria-hidden="true">
      <svg className={styles.svg} xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id={PATTERN_ID}
            width="240"
            height="150"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-28)"
          >
            <text
              x="6"
              y="90"
              className={styles.text}
              fill="currentColor"
              fontSize="16"
              letterSpacing="3"
            >
              {WATERMARK_TEXT}
            </text>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${PATTERN_ID})`} />
      </svg>
    </div>
  );
}
