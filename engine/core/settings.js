import { merge } from './util.js';

/** what each class of a world says about itself, from the first to the last: static settings (defaults), static keys (names a model may use) */
const chain = (World, what) => {
  const L = [];
  for (let C = World; C; C = Object.getPrototypeOf(C)) if (Object.hasOwn(C, what)) L.unshift(C[what]);
  return L;
};
const plain = o => !!o && Object.getPrototypeOf(o) === Object.prototype;
const said = new Set();
/** tell about names in a model.js that nothing reads: mostly slips of the pen, which would otherwise pass in silence */
export function unknown(where, given, known) {
  for (const k in given || {})
    if (!known.includes(k) && !said.has(where + k)) {
      said.add(where + k);
      console.warn(`${where} has "${k}", which nothing reads. Known here: ${known.join(', ')}`);
    }
}
/** the settings of a model on top of the defaults of its world */
export function settingsOf(World, model) {
  const base = chain(World, 'settings').reduce((a, b) => merge(a, b)),
    given = model.settings || {},
    keys = chain(World, 'keys').reduce((a, b) => Object.fromEntries(Object.keys({ ...a, ...b }).map(k => [k, [...(a[k] || []), ...(b[k] || [])]]))),
    at = `model "${model.id}":`;
  unknown(at, model, keys.model);
  for (const part of ['times', 'looks', 'quality']) for (const name in model[part]) unknown(`${at} ${part}.${name}`, model[part][name], keys[part]);
  unknown(`${at} settings`, given, Object.keys(base));
  for (const k in given)
    if (plain(base[k]) && plain(given[k]) && Object.keys(base[k]).length) unknown(`${at} settings.${k}`, given[k], Object.keys(base[k]));
  return merge(base, given);
}
