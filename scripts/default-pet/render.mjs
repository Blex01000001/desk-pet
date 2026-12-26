// Renders the default character's animations into assets/default-pet/.
// Needs ffmpeg with libvpx-vp9 on the PATH: npm run render:default-pet
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { app, BrowserWindow } from 'electron';
import { ACTIONS, drawFrame, drawIcon, FPS, HEIGHT, ICON_SIZE, WIDTH } from './slime.mjs';

const OUTPUT = 'assets/default-pet/slime-animation';
const ICON = 'assets/default-pet/icon.png';

async function rasterize(page, svg, width = WIDTH, height = HEIGHT) {
  const base64 = await page.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)});
    await image.decode();
    const canvas = new OffscreenCanvas(${width}, ${height});
    canvas.getContext('2d').drawImage(image, 0, 0);
    const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    return bytes.toBase64();
  })()`);
  return Buffer.from(base64, 'base64');
}

async function render(page, name, { frames, pose }) {
  const ffmpeg = spawn(
    'ffmpeg',
    // prettier-ignore
    [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0',
      '-crf', '24', '-b:v', '0', '-fflags', '+bitexact', '-flags:v', '+bitexact',
      `${OUTPUT}/${name}.webm`,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const closed = once(ffmpeg, 'close');
  for (let frame = 0; frame < frames; frame++) {
    ffmpeg.stdin.write(await rasterize(page, drawFrame(pose(frame / frames))));
  }
  ffmpeg.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`ffmpeg failed on ${name}`);
  console.log(`Rendered ${name}.webm`);
}

app
  .whenReady()
  .then(async () => {
    await mkdir(OUTPUT, { recursive: true });
    const page = new BrowserWindow({ show: false });
    await page.loadURL('about:blank');
    for (const [name, action] of Object.entries(ACTIONS)) await render(page, name, action);
    await writeFile(ICON, await rasterize(page, drawIcon(), ICON_SIZE, ICON_SIZE));
    app.quit();
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
