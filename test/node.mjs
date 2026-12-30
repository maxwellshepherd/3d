// The engine and the models in node: does what the import map does in the pages. load('models/hut/model.js')
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  at = f => pathToFileURL(path.join(ROOT, f)).href;
registerHooks({
  resolve(name, context, next) {
    if (name === 'three') return next(at('engine/vendor/three/three.module.js'), context);
    if (name.startsWith('three/addons/')) return next(at('engine/vendor/addons/' + name.slice(13)), context);
    if (name === 'three-mesh-bvh') return next(at('engine/vendor/three-mesh-bvh.js'), context);
    return next(name, context);
  },
  load(url, context, next) {
    return next(url, url.endsWith('.js') ? { ...context, format: 'module' } : context);
  },
});
export const load = f => import(at(f));
