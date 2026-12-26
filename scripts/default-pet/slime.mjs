// The default character, drawn as one SVG per animation frame.
export const WIDTH = 640;
export const HEIGHT = 360;
export const FPS = 24;
export const ICON_SIZE = 512;

const TAU = Math.PI * 2;
const GROUND = 344;

const wave = (t) => Math.sin(t * TAU);
/** Rises from 0 to 1 and back while `t` goes from `start` to `end`. */
const bump = (t, start, end) =>
  t <= start || t >= end ? 0 : Math.sin(((t - start) / (end - start)) * Math.PI) ** 2;

/** Each pose is a function of `t`, which runs from 0 to 1 over the animation. */
export const ACTIONS = {
  idle: {
    frames: 48,
    pose: (t) => ({ squash: 0.03 * wave(t), blink: bump(t, 0.68, 0.8) }),
  },
  look: {
    frames: 60,
    pose: (t) => ({
      squash: 0.02 * wave(t),
      look: 30 * (bump(t, 0.5, 1) - bump(t, 0, 0.5)),
      blink: bump(t, 0.46, 0.54),
    }),
  },
  hop: {
    frames: 30,
    pose: (t) => ({
      lift: 78 * bump(t, 0.25, 0.75),
      squash: 0.16 * (bump(t, 0.02, 0.3) + bump(t, 0.7, 0.98)) - 0.08 * bump(t, 0.25, 0.6),
      smile: 1,
    }),
  },
  drag: {
    frames: 24,
    pose: (t) => ({ squash: -0.12 + 0.02 * wave(2 * t), lean: 5 * wave(t), surprised: true }),
  },
  walk: {
    frames: 18,
    pose: (t) => ({
      lift: 22 * bump(t, 0.2, 0.9),
      squash: 0.09 * (0.5 + 0.5 * Math.cos(t * TAU)) - 0.03,
      lean: 4,
      look: 34,
    }),
  },
};

/** Draws one frame. Characters face right when they look to the side. */
export function drawFrame({
  squash = 0,
  lift = 0,
  lean = 0,
  look = 0,
  blink = 0,
  smile = 0,
  surprised = false,
}) {
  const transform = [
    `translate(320 ${GROUND - lift})`,
    `rotate(${lean})`,
    `scale(${1 + squash} ${1 - squash})`,
    `translate(-320 ${-GROUND})`,
  ].join(' ');
  const eyeHeight = Math.max(18 * (1 - blink), 2);
  const eye = (x) =>
    `<ellipse cx="${x}" cy="242" rx="13" ry="${eyeHeight}" fill="#173f33"/>` +
    (blink < 0.5 ? `<circle cx="${x + 5}" cy="235" r="5" fill="#fff"/>` : '');
  const mouth = surprised
    ? '<ellipse cx="320" cy="278" rx="9" ry="11" fill="#173f33"/>'
    : `<path d="M302 268Q320 ${286 + 12 * smile} 338 268" fill="none" stroke="#173f33" stroke-width="6" stroke-linecap="round"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <radialGradient id="body" cx="0.38" cy="0.28" r="0.85">
      <stop offset="0" stop-color="#b6f2d3"/>
      <stop offset="0.55" stop-color="#63d3a3"/>
      <stop offset="1" stop-color="#35a87d"/>
    </radialGradient>
  </defs>
  <g transform="${transform}">
    <path d="M320 112C402 112 458 184 458 262C458 322 414 344 320 344C226 344 182 322 182 262C182 184 238 112 320 112Z" fill="url(#body)" stroke="#23795a" stroke-width="6"/>
    <ellipse cx="262" cy="168" rx="30" ry="16" transform="rotate(-36 262 168)" fill="#fff" fill-opacity="0.75"/>
    <g transform="translate(${look} 0)">
      ${eye(274)}${eye(366)}
      <ellipse cx="240" cy="274" rx="17" ry="9" fill="#ff9d9d" fill-opacity="0.6"/>
      <ellipse cx="400" cy="274" rx="17" ry="9" fill="#ff9d9d" fill-opacity="0.6"/>
      ${mouth}
    </g>
  </g>
</svg>`;
}

/** The app icon: the slime at rest, cropped to a square. */
export function drawIcon() {
  return drawFrame({}).replace(
    `width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"`,
    `width="${ICON_SIZE}" height="${ICON_SIZE}" viewBox="172 80 296 296"`,
  );
}
