import { en } from './texts/en.ts';
import { zhHant, type Texts } from './texts/zh-hant.ts';

export type Language = 'zh-Hant' | 'en';

/** The languages by the names that their speakers know. */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  'zh-Hant': '繁體中文',
  en: 'English',
};

export const TEXTS: Readonly<Record<Language, Texts>> = { 'zh-Hant': zhHant, en };

/** Returns null for anything that is not one of the languages. */
export function readLanguage(value: unknown): Language | null {
  return value === 'zh-Hant' || value === 'en' ? value : null;
}

/** Picks the language for someone whose system uses `locale`, such as "zh-TW". */
export function languageFor(locale: string | undefined): Language {
  return /^zh\b/i.test(locale ?? '') ? 'zh-Hant' : 'en';
}

const PARAMETER = 'language';

/** The address at which a page of the app shows in `language`. */
export function pageIn(language: Language, pageUrl: string): string {
  return `${pageUrl}?${PARAMETER}=${language}`;
}

/** The language of the page with the query `search`. */
export function languageOfPage(search: string): Language {
  return readLanguage(new URLSearchParams(search).get(PARAMETER)) ?? 'en';
}
