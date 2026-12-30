// The loading picture of a model, assets/poster.jpg (1600 x 1000), and icon180.png, icon192.png, icon512.png when it has a manifest.      gpu.sh node poster.mjs <model> '<view as JSON>' [--name=poster_in] [--middle=0.5]
// The view as in parts.js, for example '{"place":"garden","mode":"fly","time":"sunset"}' or '{"at":[4,2,6],"look3":[0,1,0],"fov":55}'. --middle: where the square of the icons sits across the picture
import fs from 'node:fs';
import path from 'node:path';
import { open, log, flags, words, FOLDER, model, plan, closeAll } from './lib.mjs';
const view = words[1] ? JSON.parse(words[1]) : plan.views.light[0][1],
  name = flags.name || 'poster',
  p = await open('new', { query: 'quality=high', streamed: true, width: 1600, height: 1000, label: model }),
  files = await p.run(
    async (v, icons, middle) => {
      await __T.go(v);
      const from = house.renderer.domElement,
        cut = async (w, h, type, x = 0, sw = from.width) => {
          house.frame(1 / 60);
          const c = Object.assign(document.createElement('canvas'), { width: w, height: h }),
            g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(from, x, 0, sw, from.height, 0, 0, w, h);
          return c.toDataURL(type, 0.86);
        },
        side = from.height,
        x = Math.min(from.width - side, Math.max(0, from.width * middle - side / 2)),
        out = { jpg: await cut(1600, 1000, 'image/jpeg') };
      if (icons) for (const n of [180, 192, 512]) out[n] = await cut(n, n, 'image/png', x, side);
      return out;
    },
    view,
    name === 'poster' && fs.existsSync(path.join(FOLDER, 'manifest.webmanifest')),
    +(flags.middle ?? 0.5)
  );
for (const [k, d] of Object.entries(files)) {
  const f = path.join(FOLDER, 'assets', k === 'jpg' ? name + '.jpg' : `icon${k}.png`),
    b = Buffer.from(d.split(',')[1], 'base64');
  fs.writeFileSync(f, b);
  log(path.relative(process.cwd(), f), (b.length / 1024).toFixed(0) + ' KB');
}
await closeAll();
