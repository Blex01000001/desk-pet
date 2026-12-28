import { languageOfPage, TEXTS } from '../shared/language.ts';

/** The language of the page, which stays the same until it is loaded again. */
export const language = languageOfPage(location.search);
/** What the page says. */
export const texts = TEXTS[language];

/** The attributes that name a text, and what they fill. */
const ATTRIBUTES = {
  'data-title': 'title',
  'data-label': 'aria-label',
  'data-placeholder': 'placeholder',
} as const;

document.documentElement.lang = language;
fill(document);
// The content of a template is not part of the document.
for (const { content } of document.querySelectorAll('template')) fill(content);

/** Puts the texts in the places that name them, such as `data-text="common.save"`. */
function fill(root: Document | DocumentFragment): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-text]')) {
    element.textContent = find(element.dataset.text!);
  }
  // Text beside other elements, where an element of its own would change the layout.
  for (const element of root.querySelectorAll<HTMLElement>('[data-text-node]')) {
    element.replaceWith(find(element.dataset.textNode!));
  }
  for (const [name, attribute] of Object.entries(ATTRIBUTES)) {
    for (const element of root.querySelectorAll(`[${name}]`)) {
      element.setAttribute(attribute, find(element.getAttribute(name)!));
    }
  }
}

function find(key: string): string {
  let found: unknown = texts;
  for (const part of key.split('.')) found = Object(found)[part];
  if (typeof found !== 'string') throw new Error(`There is no text "${key}".`);
  return found;
}
