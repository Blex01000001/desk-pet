import type { CharacterActions } from '../shared/character.ts';
import { TEXTS } from '../shared/language.ts';
import type { Texts } from '../shared/texts/zh-hant.ts';
import type { ConfigGroup } from './character-config.ts';
import { texts } from './texts.ts';

/** A category that the app has a name for. */
type KnownCategory = keyof Texts['categories'];

type CategoryName =
  | { known: KnownCategory }
  /** Named by a folder or the config file. */
  | { custom: string };

/** A part of the menu that lists the actions. */
export type ActionCategory = CategoryName & { actions: string[] };

/**
 * Guesses a category from the name of an action. The first match counts, so
 * the more specific ones come first. English words must stand on their own:
 * "tea" is not found in "steady".
 */
const RULES: readonly { category: KnownCategory; pattern: RegExp }[] = [
  { category: 'balance', pattern: words('余额|餘額', 'balance') },
  {
    category: 'food',
    pattern: words(
      '吃(?![惊驚醋])|喝(?!彩)|饮料|飲料|奶茶|咖啡|蛋糕|月饼|月餅|零食|点心|點心|火锅|火鍋|用餐|野餐',
      'eat|eats|eating|drink|drinks|drinking|food|snack|meal|lunch|dinner|breakfast|tea|coffee|cake|cookie',
    ),
  },
  { category: 'dance', pattern: words('舞(?!台|臺)', 'dance|dances|dancing') },
  {
    category: 'rest',
    pattern: words('睡|哈欠|犯困|打盹|休息|午休', 'sleep|sleeps|sleeping|nap|yawn|rest|resting'),
  },
  {
    category: 'study',
    pattern: words(
      '看书|看書|读书|讀書|阅读|閱讀|写字|寫字|写作|寫作|学习|學習|工作|打字|办公|辦公',
      'read|reads|reading|write|writing|study|studying|work|working|typing',
    ),
  },
  {
    category: 'fun',
    pattern: words(
      '玩|球|棋|游戏|遊戲|抛接|拋接|杂耍|雜耍|魔术|魔術|唱|弹琴|彈琴|吉他',
      'play|plays|playing|game|ball|chess|juggle|juggling|magic|sing|singing',
    ),
  },
];

const ORDER: readonly KnownCategory[] = [
  'daily',
  ...RULES.map(({ category }) => category),
  'reaction',
  'walk',
  'flight',
  'other',
];

/**
 * Sorts every action into one category. The folder that holds the video, given
 * in `folders`, always decides. Without one, reactions, walks and flights are
 * known from their use. For the rest, a category named in the config file comes before a
 * guess from the name.
 */
export function categorizeActions(
  names: readonly string[],
  uses: CharacterActions,
  groups: readonly ConfigGroup[],
  folders: ReadonlyMap<string, string> = new Map(),
): ActionCategory[] {
  const categoryOf = (name: string): CategoryName => {
    const folder = folders.get(name);
    if (folder !== undefined) return recognize(folder);
    if (name === uses.drag || uses.click.includes(name)) return { known: 'reaction' };
    if (uses.walk.includes(name)) return { known: 'walk' };
    if ([...uses.start, ...uses.end].some((flight) => flight.name === name)) {
      return { known: 'flight' };
    }
    const group = groups.find(({ id, actions }) => id !== null && actions.includes(name));
    if (group !== undefined) return recognize(group.id!);
    const rule = RULES.find(({ pattern }) => pattern.test(name));
    return { known: rule?.category ?? (uses.other.includes(name) ? 'other' : 'daily') };
  };

  const categories = new Map<string, ActionCategory>();
  for (const name of names) {
    const category = categoryOf(name);
    const key = JSON.stringify(category);
    const listed = categories.get(key);
    if (listed === undefined) categories.set(key, { ...category, actions: [name] });
    else listed.actions.push(name);
  }
  // Categories named by a folder or the config file follow the daily ones.
  const position = (category: CategoryName): number =>
    'known' in category ? ORDER.indexOf(category.known) : 0.5;
  return [...categories.values()].sort((a, b) => position(a) - position(b));
}

/** What the menu calls a category. */
export function nameOfCategory(category: CategoryName): string {
  return 'known' in category ? texts.categories[category.known] : category.custom;
}

/** A folder or a pack can use the name of a category that the app knows, in any language. */
function recognize(name: string): CategoryName {
  const wanted = name.toLowerCase();
  const known = ORDER.find((category) =>
    Object.values(TEXTS).some(({ categories }) => categories[category].toLowerCase() === wanted),
  );
  return known === undefined ? { custom: name } : { known };
}

function words(chinese: string, english: string): RegExp {
  return new RegExp(`${chinese}|(?<![a-z])(?:${english})(?![a-z])`, 'i');
}
