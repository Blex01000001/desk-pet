import type { CharacterActions } from '../shared/character.ts';
import type { ConfigGroup } from './character-config.ts';

/** A part of the menu that lists the actions. */
export interface ActionCategory {
  label: string;
  actions: string[];
}

const REACTION = '互動反應';
const WALK = '走動';
const FLIGHT = '啟動與結束';
const DAILY = '日常';
const OTHER = '其他';

/**
 * Guesses a category from the name of an action. The first match counts, so
 * the more specific ones come first. English words must stand on their own:
 * "tea" is not found in "steady".
 */
const RULES: readonly { label: string; pattern: RegExp }[] = [
  { label: '餘額', pattern: words('余额|餘額', 'balance') },
  {
    label: '吃東西',
    pattern: words(
      '吃(?![惊驚醋])|喝(?!彩)|饮料|飲料|奶茶|咖啡|蛋糕|月饼|月餅|零食|点心|點心|火锅|火鍋|用餐|野餐',
      'eat|eats|eating|drink|drinks|drinking|food|snack|meal|lunch|dinner|breakfast|tea|coffee|cake|cookie',
    ),
  },
  { label: '跳舞', pattern: words('舞(?!台|臺)', 'dance|dances|dancing') },
  {
    label: '休息',
    pattern: words('睡|哈欠|犯困|打盹|休息|午休', 'sleep|sleeps|sleeping|nap|yawn|rest|resting'),
  },
  {
    label: '讀書工作',
    pattern: words(
      '看书|看書|读书|讀書|阅读|閱讀|写字|寫字|写作|寫作|学习|學習|工作|打字|办公|辦公',
      'read|reads|reading|write|writing|study|studying|work|working|typing',
    ),
  },
  {
    label: '玩耍',
    pattern: words(
      '玩|球|棋|游戏|遊戲|抛接|拋接|杂耍|雜耍|魔术|魔術|唱|弹琴|彈琴|吉他',
      'play|plays|playing|game|ball|chess|juggle|juggling|magic|sing|singing',
    ),
  },
];

const ORDER = [DAILY, ...RULES.map(({ label }) => label), REACTION, WALK, FLIGHT, OTHER];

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
  const labelOf = (name: string): string => {
    const folder = folders.get(name);
    if (folder !== undefined) return folder;
    if (name === uses.drag || uses.click.includes(name)) return REACTION;
    if (uses.walk.includes(name)) return WALK;
    if ([...uses.start, ...uses.end].some((flight) => flight.name === name)) return FLIGHT;
    const group = groups.find(({ id, actions }) => id !== null && actions.includes(name));
    return (
      group?.id ??
      RULES.find(({ pattern }) => pattern.test(name))?.label ??
      (uses.other.includes(name) ? OTHER : DAILY)
    );
  };

  const categories = new Map<string, string[]>();
  for (const name of names) {
    const label = labelOf(name);
    const actions = categories.get(label);
    if (actions === undefined) categories.set(label, [name]);
    else actions.push(name);
  }
  // Categories named by a folder or the config file follow the daily ones.
  const position = (label: string): number => {
    const index = ORDER.indexOf(label);
    return index === -1 ? 0.5 : index;
  };
  return [...categories]
    .map(([label, actions]) => ({ label, actions }))
    .sort((a, b) => position(a.label) - position(b.label));
}

function words(chinese: string, english: string): RegExp {
  return new RegExp(`${chinese}|(?<![a-z])(?:${english})(?![a-z])`, 'i');
}
