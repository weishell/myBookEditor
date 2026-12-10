// URL 判断的单一出口
//
// 这些正则原本散落在粘贴转换、图片管线、Word 导入、嵌入块、docx 预览等 5 处，
// 改一处漏一处。集中到这里后，调用方只表达“我要判断什么”，不再各自写正则。

/** 外链：http(s):// 开头 */
export const isHttpUrl = (value?: string | null): boolean => /^https?:\/\//i.test(value || '');

/** 内联图片：data:image/... */
export const isDataImageUrl = (value?: string | null): boolean =>
  /^data:image\//i.test(value || '');

/** 本站媒体相对路径：media/... 或 /media/... */
export const isLocalMediaPath = (value?: string | null): boolean =>
  /^\/?media\//i.test(value || '');

/**
 * 可以直接展示 / 需要本地化的图片地址：
 * 外链、data:、以及本站 /media/ 路径（Word 导入落盘后的图片就是最后一种）。
 */
export const isSupportedImageSource = (value?: string | null): boolean =>
  isHttpUrl(value) || isDataImageUrl(value) || isLocalMediaPath(value);
