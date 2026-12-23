import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// 只有简中随首屏打包（它同时是 fallbackLng）；其余语言按需拉取，见 ensureLocale
import zh from './locales/zh';

export type AppLanguage = 'zh' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'fr' | 'de';

export const SUPPORTED_LANGUAGES: AppLanguage[] = ['zh', 'zh-TW', 'en', 'ja', 'ko', 'fr', 'de'];

/**
 * 触发按钮 / 下拉行右侧展示的语言短码。
 * 刻意不随当前语言变化（语言名本身用各语言的原生写法，见 locales 里的 `languages`）。
 */
export const LANGUAGE_SHORT: Record<AppLanguage, string> = {
  zh: '中',
  'zh-TW': '繁',
  en: 'EN',
  ja: '日',
  ko: '한',
  fr: 'FR',
  de: 'DE',
};

const STORAGE_KEY = 'mybook-language';

/**
 * 非简中词条的加载器：每种语言一个独立 chunk。
 * 7 种语言合计约 90 KB，全部静态 import 会挤进首屏，而用户实际只用一种。
 */
const LAZY_LOCALES: Record<Exclude<AppLanguage, 'zh'>, () => Promise<{ default: object }>> = {
  'zh-TW': () => import('./locales/zh-TW'),
  en: () => import('./locales/en'),
  ja: () => import('./locales/ja'),
  ko: () => import('./locales/ko'),
  fr: () => import('./locales/fr'),
  de: () => import('./locales/de'),
};

const loadedLocales = new Set<AppLanguage>(['zh']);

/**
 * 确保某语言词条已注册（幂等）。
 * 切换语言前必须先 await 它，否则切换那一刻新语言还没有词条，界面会先回落到简中。
 */
export async function ensureLocale(lng: AppLanguage): Promise<void> {
  if (loadedLocales.has(lng)) return;
  const loader = LAZY_LOCALES[lng as Exclude<AppLanguage, 'zh'>];
  if (!loader) return;
  const mod = await loader();
  i18n.addResourceBundle(lng, 'translation', mod.default, true, true);
  loadedLocales.add(lng);
}

/** 上次选择的语言（校验合法性），无记录时回退简中 */
function readStoredLanguage(): AppLanguage {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && (SUPPORTED_LANGUAGES as string[]).includes(v)) return v as AppLanguage;
  } catch {
    /* localStorage 不可用，忽略 */
  }
  return 'zh';
}

const initPromise = i18n.use(initReactI18next).init({
  // 只先给简中：其它语言在 i18nReady / 切换语言时再补
  resources: {
    zh: { translation: zh },
  },
  lng: 'zh',
  fallbackLng: 'zh',
  interpolation: {
    escapeValue: false,
  },
});

/**
 * 首屏语言就绪：main.tsx 在首次渲染前 await 它。
 * 先把上次选的词条拉下来再切语言，避免"先闪一下简中、再变成英文"。
 */
export const i18nReady: Promise<void> = (async () => {
  await initPromise;
  const target = readStoredLanguage();
  if (target === 'zh') return;
  await ensureLocale(target);
  await i18n.changeLanguage(target);
})();

// 记住语言选择，并同步 <html lang>（供字体回退 / 无障碍使用）；刷新后不丢。
i18n.on('languageChanged', (lng) => {
  try {
    localStorage.setItem(STORAGE_KEY, lng);
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng;
  }
});

export default i18n;
