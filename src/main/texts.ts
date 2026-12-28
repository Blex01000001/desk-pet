import { TEXTS, type Language } from '../shared/language.ts';
import type { Texts } from '../shared/texts/zh-hant.ts';

export let language: Language = 'zh-Hant';
/** What menus, dialogs and errors say. Look a text up when it is needed: the language can change. */
export let texts: Texts = TEXTS[language];

export function setLanguage(chosen: Language): void {
  language = chosen;
  texts = TEXTS[chosen];
}
