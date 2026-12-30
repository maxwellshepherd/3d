/** Editing the shader texts of three.js. A text that is not found is an error: after an update of three.js nothing gets lost silently */
export function swap(text, ...pairs) {
  for (let i = 0; i < pairs.length; i += 2) {
    const [find, put] = [pairs[i], pairs[i + 1]];
    if (!(find instanceof RegExp ? find.test(text) : text.includes(find))) throw new Error('not found in the shader: ' + find);
    text = text.replace(find, put);
  }
  return text;
}
const texts = new Map();
/** three.js takes two materials with one customProgramCacheKey for the same program. This says so when their texts differ */
export function sameText(key, { vertexShader, fragmentShader }) {
  const t = vertexShader + fragmentShader,
    had = texts.get(key);
  if (had === undefined) texts.set(key, t);
  else if (had !== t) console.error(`two different shader texts share the program key ${key}: put what differs into the key`);
}
