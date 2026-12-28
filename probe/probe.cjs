// Records the pet while it takes off and prints how much of it shows in each frame.
const { app, BrowserWindow, screen } = require('electron');
const { spawn } = require('node:child_process');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t = () => Date.now() % 100000;
app.on('browser-window-created', (_e, w) => {
  w.webContents.on('dom-ready', () => {
    if (!/flight/.test(w.webContents.getURL())) return;
    console.log('flight dom', t());
    w.webContents.ipc.on('flight:ready', () => console.log('flight ready', t()));
  });
  w.on('show', () => console.log('show', w.webContents.getURL(), t()));
});
app.whenReady().then(async () => {
  await wait(4000);
  const w = BrowserWindow.getAllWindows()[0];
  const b = screen.dipToScreenRect ? screen.dipToScreenRect(w, w.getBounds()) : w.getBounds();
  const W = b.width & ~1, H = b.height & ~1;
  // A plain window behind the pet.
  const back = new BrowserWindow({ x: 0, y: 0, width: 1900, height: 1000, frame: false, focusable: false, skipTaskbar: true });
  await back.loadURL('data:text/html,<body style="background:white">'); w.moveTop();
  for (let run = 0; run < 3; run++) {
    const input = process.platform === 'win32'
      ? ['-f', 'gdigrab', '-framerate', '60', '-offset_x', b.x, '-offset_y', b.y, '-video_size', `${W}x${H}`, '-i', 'desktop']
      : ['-f', 'x11grab', '-framerate', '60', '-video_size', `${W}x${H}`, '-i', `${process.env.DISPLAY}+${b.x},${b.y}`];
    const ff = spawn('ffmpeg', ['-v', 'error', ...input.map(String), '-t', '2.6', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
    const parts = []; ff.stdout.on('data', (d) => { if (!parts.length) console.log('first frame', t()); parts.push(d); });
    ff.stderr.on('data', (d) => console.log(String(d)));
    const done = new Promise((r) => ff.on('close', r));
    await wait(1500);
    console.log('preview', t());
    w.webContents.send('pet:preview', 'end', { name: 'fly', contact: 0.6, inPlace: false, direction: 'top' });
    await done;
    const all = Buffer.concat(parts), size = W * H * 3, out = [];
    for (let i = 0; i + size <= all.length; i += size) {
      let n = 0, s = 0;
      for (let p = i; p < i + size; p += 12) {
        const r = all[p], g = all[p + 1];
        if (g - r > 40) { n++; s += g - r; }
      }
      out.push(`${n}:${n ? Math.round(s / n) : 0}`);
    }
    console.log(`run ${run} frames ${out.length}:`, out.join(' '));
    await wait(2500);
  }
  app.exit(0);
});
