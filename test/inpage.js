// Helpers that run inside the page under test (put there before any of its own scripts): window.__T
// They reach the engine only through window.house (the world) and three.js itself, so that they work on both versions.
(() => {
  if (window.__T) return;
  const O = window.__T_OPT || {},
    T = (window.__T = { events: null, streamed: false, texNames: new Map() });
  // ------------------------------------------------------------------ sources of chance, pinned here and not in the engine
  // 1. Math.random starts from a fixed seed   2. no picture is drawn in real time: requestAnimationFrame only takes notes until T.release()   3. T.clock() replaces performance.now while inputs are played
  {
    let s = 0x2545f491;
    const real = Math.random;
    Math.random = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
    T.realRandom = real;
  }
  if (O.hold) {
    const raf = window.requestAnimationFrame.bind(window),
      caf = window.cancelAnimationFrame.bind(window),
      held = new Map();
    let id = 1e6;
    window.requestAnimationFrame = f => {
      held.set(++id, f);
      return id;
    };
    window.cancelAnimationFrame = i => held.delete(i) || caf(i);
    T.release = () => {
      window.requestAnimationFrame = raf;
      const L = [...held.values()];
      held.clear();
      L.forEach(f => raf(f));
    };
    T.heldFrames = () => held.size;
  }
  {
    const real = performance.now.bind(performance);
    let now = null;
    T.realNow = real;
    T.clock = t => {
      now = t;
    };
    T.tick = dt => {
      now += dt * 1000;
    };
    performance.now = () => now ?? real();
  }
  // the world announces 'streamed' once; it may do so before a test starts to listen
  {
    let h;
    Object.defineProperty(window, 'house', {
      configurable: true,
      get: () => h,
      set: v => {
        h = v;
        v?.addEventListener?.('streamed', () => {
          T.streamed = true;
          T.streamedAt = T.realNow();
        });
      },
    });
  }
  // ------------------------------------------------------------------ graphics memory: what the page asks the driver for (only calls that allocate are watched)
  if (O.memory) {
    const M = (T.mem = { tex: new Map(), buf: new Map(), rb: new Map() }),
      P = WebGL2RenderingContext.prototype,
      G = WebGL2RenderingContext,
      BPP = new Map();
    const say = (k, n) => {
      if (G[k] !== undefined) BPP.set(G[k], n);
    };
    for (const [n, L] of [
      [1, ['R8', 'R8UI']],
      [2, ['RG8', 'R16F', 'DEPTH_COMPONENT16', 'RGB565', 'RGBA4']],
      [
        4,
        [
          'RGBA8',
          'SRGB8_ALPHA8',
          'RGB10_A2',
          'R11F_G11F_B10F',
          'RG16F',
          'R32F',
          'DEPTH_COMPONENT24',
          'DEPTH_COMPONENT32F',
          'DEPTH24_STENCIL8',
          'R32UI',
          'RGB9_E5',
        ],
      ],
      [8, ['RGBA16F', 'RG32F', 'DEPTH32F_STENCIL8']],
      [16, ['RGBA32F']],
      [3, ['RGB8', 'SRGB8']],
      [6, ['RGB16F']],
      [12, ['RGB32F']],
    ])
      for (const k of L) say(k, n);
    const cbpp = f =>
      ({
        0x8e8c: 1,
        0x8e8d: 1,
        0x8e8e: 1,
        0x8e8f: 1,
        0x83f0: 0.5,
        0x83f1: 0.5,
        0x83f2: 1,
        0x83f3: 1,
        0x8c4c: 0.5,
        0x8c4d: 0.5,
        0x8c4e: 1,
        0x8c4f: 1,
        0x9274: 0.5,
        0x9275: 0.5,
        0x9278: 1,
        0x9279: 1,
        0x93b0: 1,
        0x93d0: 1,
        0x8dbb: 0.5,
        0x8dbd: 1,
      })[f];
    const bound = (gl, t) =>
        gl.getParameter(
          t === gl.TEXTURE_2D
            ? gl.TEXTURE_BINDING_2D
            : t === gl.TEXTURE_3D
              ? gl.TEXTURE_BINDING_3D
              : t === gl.TEXTURE_2D_ARRAY
                ? gl.TEXTURE_BINDING_2D_ARRAY
                : gl.TEXTURE_BINDING_CUBE_MAP
        ),
      mips = (w, h, n, b) => {
        let s = 0;
        for (let i = 0; i < n; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i);
        return s * b;
      };
    const wrap = (k, f) => {
      const o = P[k];
      if (o)
        P[k] = function (...a) {
          f(this, a);
          return o.apply(this, a);
        };
    };
    const tex = (gl, t, id, bytes) => {
        const o = bound(gl, t);
        if (!o) return;
        const m = M.tex.get(o) || new Map();
        m.set(id, bytes);
        M.tex.set(o, m);
      },
      unknown = (T.memUnknown = new Set()),
      bpp = f => BPP.get(f) ?? cbpp(f) ?? (unknown.add('0x' + f.toString(16)), 4);
    wrap('texStorage2D', (gl, [t, n, f, w, h]) => {
      tex(gl, t, 'all', mips(w, h, n, bpp(f)) * (t === gl.TEXTURE_CUBE_MAP ? 6 : 1));
    });
    wrap('texStorage3D', (gl, [t, n, f, w, h, d]) => {
      tex(gl, t, 'all', mips(w, h, n, bpp(f)) * d);
    });
    wrap('texImage2D', (gl, a) => {
      const [t, l, f] = a,
        src = a.length === 6 ? a[5] : null,
        w = src ? src.videoWidth || src.naturalWidth || src.width : a[3],
        h = src ? src.videoHeight || src.naturalHeight || src.height : a[4],
        cube = t >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && t <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z;
      tex(gl, cube ? gl.TEXTURE_CUBE_MAP : t, t + '/' + l, w * h * bpp(f === gl.RGBA ? gl.RGBA8 : f === gl.RED ? gl.R8 : f));
    });
    wrap('compressedTexImage2D', (gl, a) => {
      const [t, l, f, w, h] = a,
        cube = t >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && t <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z;
      tex(gl, cube ? gl.TEXTURE_CUBE_MAP : t, t + '/' + l, Math.ceil(w / 4) * Math.ceil(h / 4) * 16 * (cbpp(f) ?? 1));
    });
    wrap('deleteTexture', (gl, [o]) => {
      M.tex.delete(o);
    });
    wrap('bufferData', (gl, [t, d]) => {
      const k = {
          [gl.ARRAY_BUFFER]: gl.ARRAY_BUFFER_BINDING,
          [gl.ELEMENT_ARRAY_BUFFER]: gl.ELEMENT_ARRAY_BUFFER_BINDING,
          [gl.UNIFORM_BUFFER]: gl.UNIFORM_BUFFER_BINDING,
          [gl.PIXEL_PACK_BUFFER]: gl.PIXEL_PACK_BUFFER_BINDING,
        }[t],
        o = k && gl.getParameter(k);
      if (o) M.buf.set(o, typeof d === 'number' ? d : d?.byteLength || 0);
    });
    wrap('deleteBuffer', (gl, [o]) => {
      M.buf.delete(o);
    });
    wrap('renderbufferStorage', (gl, [t, f, w, h]) => {
      const o = gl.getParameter(gl.RENDERBUFFER_BINDING);
      if (o) M.rb.set(o, w * h * bpp(f));
    });
    wrap('renderbufferStorageMultisample', (gl, [t, n, f, w, h]) => {
      const o = gl.getParameter(gl.RENDERBUFFER_BINDING);
      if (o) M.rb.set(o, w * h * bpp(f) * Math.max(1, n));
    });
    wrap('deleteRenderbuffer', (gl, [o]) => {
      M.rb.delete(o);
    });
    /** megabytes by kind; mipmaps made by generateMipmap on texImage2D textures are not counted */
    T.memory = () => {
      const sum = m => {
          let s = 0;
          for (const v of m.values())
            if (v instanceof Map) for (const q of v.values()) s += q;
            else s += v;
          return s;
        },
        mb = v => Math.round(v / 1e5) / 10;
      const t = sum(M.tex),
        b = sum(M.buf),
        r = sum(M.rb);
      return {
        textures: mb(t),
        geometry: mb(b),
        targets: mb(r),
        all: mb(t + b + r),
        objects: [M.tex.size, M.buf.size, M.rb.size],
        unknownFormats: [...unknown],
      };
    };
  }
  // ------------------------------------------------------------------ small things
  T.three = async () => {
    if (window.THREE?.ShaderLib) return window.THREE;
    if (window.__THREE?.ShaderLib) return window.__THREE;
    await new Promise((ok, no) => {
      const s = document.createElement('script');
      s.type = 'module';
      s.textContent = "import * as T from 'three'; window.__THREE = T; dispatchEvent(new Event('three-here'));";
      addEventListener('three-here', ok, { once: true });
      setTimeout(() => no(new Error('the page has neither window.THREE nor an import map with "three"')), 15000);
      document.head.append(s);
    });
    return window.__THREE;
  };
  T.hash = s => {
    let a = 0xdeadbeef,
      b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0');
  };
  /** hash of the bytes of a typed array; every: take only each n-th block of 4 bytes (large pictures) */
  T.bytes = (arr, every = 1) => {
    const n = arr.byteLength >> 2;
    let a = 0xdeadbeef ^ arr.byteLength,
      b = 0x41c6ce57;
    const W =
      arr.byteOffset % 4 ? new Uint32Array(arr.buffer.slice(arr.byteOffset, arr.byteOffset + n * 4)) : new Uint32Array(arr.buffer, arr.byteOffset, n);
    for (let i = 0; i < n; i += every) {
      a = Math.imul(a ^ W[i], 2654435761);
      a ^= a >>> 15;
      b = Math.imul(b + W[i], 1597334677);
      b ^= b >>> 13;
    }
    const B = new Uint8Array(arr.buffer, arr.byteOffset + n * 4, arr.byteLength - n * 4);
    for (const c of B) a = Math.imul(a ^ c, 2654435761);
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
  };
  const W = (T.world = () => window.house);
  T.need = (o, k) => {
    if (o?.[k] === undefined) throw new Error('the tests need house.' + k + ', which this version does not have');
    return o[k];
  };
  /** stop the clock of the page and bring everything that depends on the time since loading to a fixed place */
  T.prep = () => {
    const h = W();
    h.stop();
    h.adaptive = false;
    T.pin();
    return !!h;
  };
  T.pin = (t = 10) => {
    const h = W();
    T.need(h, 'u');
    h.u.uTime.value = t;
    for (const f of h.fans || []) {
      if (f.node) f.node.rotation.y = 0;
      if ('v' in f) f.v = f.dyn?.speed;
    }
  };
  /** everything but drawing: used where only numbers are of interest */
  T.noDraw = on => {
    const r = W().renderer;
    if (on && !T._draw) {
      T._draw = [Object.getOwnPropertyDescriptor(r, 'render'), Object.getOwnPropertyDescriptor(r, 'compile')];
      r.render = () => {};
      r.compile = () => new Set();
    } else if (!on && T._draw) {
      for (const [i, k] of ['render', 'compile'].entries()) {
        delete r[k];
        if (T._draw[i]) Object.defineProperty(r, k, T._draw[i]);
      }
      T._draw = null;
    }
  };
  T.frames = (n, dt = 1 / 60) => {
    const h = W();
    for (let i = 0; i < n; i++) h.frame(dt);
  };
  /** go somewhere: { place | at:[x,y,z], yaw, pitch, fov, roll | orbit:{yaw,pitch,dist,target} | cut: floor, time, look, state, do: script, frames } */
  T.go = async v => {
    const h = W(),
      THREE = await T.three();
    T.pin();
    if (v.time && h.time !== v.time) h.setTime(v.time);
    if (v.look && h.lookName !== v.look) h.setLook(v.look);
    if (v.cut !== undefined || v.orbit) {
      if (h.mode !== 'orbit') h.setMode('orbit');
      if (v.cut !== undefined && v.cut !== null) {
        if ((h.cutaway ?? null) !== v.cut)
          await new Promise((ok, no) => {
            const t = setTimeout(() => no(new Error('the cut never opened')), 600000),
              on = e => {
                if (e.floor === v.cut) {
                  h.removeEventListener('cutchange', on);
                  clearTimeout(t);
                  ok();
                }
              };
            h.addEventListener('cutchange', on);
            h.setCutaway(v.cut);
          });
        if (!v.orbit) {
          for (let i = 0; i < 600 && h._orbitTo !== null; i++) h._place ? h._place(0.05) : h.frame(0.05);
        }
      } else if (h.cutaway != null) h.setCutaway(null);
      if (v.orbit) {
        const o = h.orbit;
        if ('_orbitTo' in h) h._orbitTo = null;
        o.yaw = v.orbit.yaw;
        o.pitch = v.orbit.pitch;
        o.dist = v.orbit.dist;
        o.target.set(...v.orbit.target);
      }
    } else if (v.at) {
      const b = v.look3;
      let { yaw = 0, pitch = 0 } = v;
      if (b) {
        const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...v.at)).normalize();
        yaw = Math.atan2(-d.x, -d.z) * 57.29577951;
        pitch = Math.asin(d.y) * 57.29577951;
      }
      h.setCamera({ position: v.at, yaw, pitch, fov: v.fov || 68, roll: v.roll || 0 });
    } else if (v.place) {
      if (h.mode !== (v.mode || 'walk')) h.setMode(v.mode || 'walk');
      if (h.teleport(v.place) === false) throw new Error('no such place: ' + v.place);
      if (h.mode !== (v.mode || 'walk')) h.setMode(v.mode || 'walk');
    }
    if (v.state && (h.state !== v.state || h._k !== +(v.state === 'after'))) h.setState(v.state, { instant: true });
    if (v.do) await new Function('house', 'THREE', 'T', `return (async()=>{${v.do}})()`)(h, THREE, T);
    h.settle(v.settle ?? 3);
    T.pin();
    if (v.frames) {
      T.frames(v.frames[0], v.frames[1]);
    } else h.settle(1);
  };
  /** the picture just drawn, bottom row first, exactly as it is in the canvas */
  T.read = () => {
    const gl = W().renderer.getContext(),
      w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight,
      d = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d);
    return { w, h, d };
  };
  T.shot = async (v, to) => {
    await T.go(v);
    const s = T.read(),
      h = W(),
      i = h.renderer.info;
    await fetch(to, { method: 'POST', body: s.d });
    return {
      w: s.w,
      h: s.h,
      calls: i.render.calls,
      tris: i.render.triangles,
      exposure: h.renderer.toneMappingExposure,
      lost: h.renderer.getContext().isContextLost(),
    };
  };
  /** the order in which one picture is drawn: [mesh, material, program source] of every draw call. For questions such as: why do single pixels differ while everything else is the same? */
  T.order = () => {
    const h = W(),
      r = h.renderer,
      was = r.renderBufferDirect,
      L = [];
    r.renderBufferDirect = function (cam, scene, g, m, o, grp) {
      L.push(`${o.name || o.type}|${m.name || m.type}|${o.geometry.index?.count ?? 0}|${r.getRenderTarget()?.width ?? 'screen'}`);
      return was.call(this, cam, scene, g, m, o, grp);
    };
    h.frame(0);
    r.renderBufferDirect = was;
    return L;
  };
  // ------------------------------------------------------------------ materials
  const isTex = v => v?.isTexture,
    plain = v => v && typeof v === 'object' && (v.constructor === Object || v.constructor === undefined);
  /** a texture by what is in it: the same file gives the same text on both sides whatever the engine calls it */
  T.tex = t => {
    if (!t) return null;
    const c = (T.texCache ||= new WeakMap()),
      kind = [t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy, t.colorSpace, t.channel, t.format, t.type, +t.flipY].join();
    const old = c.get(t);
    if (old && old[0] === t.version && old[1] === t.source) return old[2] + ' ' + kind;
    const i = t.image,
      one = Array.isArray(i) ? i[0] : i,
      w = one?.width,
      h = one?.height;
    let s;
    if (t.isRenderTargetTexture || t.isFramebufferTexture || t.isDepthTexture) return `target ${w}x${h}${t.isCubeTexture ? ' cube' : ''} ${kind}`;
    const m = t.mipmaps?.length ? t.mipmaps : null,
      d = m?.[0]?.data || one?.data;
    if (d) s = `${w}x${h}${m ? '/' + m.length : ''} #${T.bytes(d, d.byteLength > 65536 ? 7 : 1)}`;
    else if (one && w) {
      const k = document.createElement('canvas');
      k.width = k.height = 64;
      const g = k.getContext('2d', { willReadFrequently: true });
      g.drawImage(one, 0, 0, 64, 64);
      s = `${w}x${h} #${T.hash(String.fromCharCode(...g.getImageData(0, 0, 64, 64).data))}`;
    } else s = 'empty';
    c.set(t, [t.version, t.source, s]);
    return s + ' ' + kind;
  };
  T.nameTextures = () => {
    const h = W(),
      N = T.texNames;
    N.clear();
    for (const [n, t] of Object.entries(h.tex || {})) if (isTex(t)) N.set(t, n);
    for (const [n, u] of Object.entries(h.lmU || {})) if (isTex(u?.value)) N.set(u.value, 'lm ' + n);
    (h.lm || []).forEach?.((q, i) => {
      for (const k in q) if (isTex(q[k])) N.set(q[k], `lm ${i}_${k}`);
    });
  };
  const flat = (v, d = 0) =>
    v === null || v === undefined
      ? null
      : typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string'
        ? v
        : isTex(v)
          ? { tex: T.tex(v), name: T.texNames.get(v) }
          : v.isPlane
            ? [...v.normal.toArray(), v.constant]
            : typeof v.toArray === 'function'
              ? v.toArray()
              : ArrayBuffer.isView(v)
                ? [...v]
                : Array.isArray(v)
                  ? v.map(q => flat(q, d + 1))
                  : plain(v) && d < 4
                    ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, flat(q, d + 1)]))
                    : undefined;
  T.flat = flat;
  /** GLSL without comments and spacing; numbers in one spelling. Lines that begin with # stay whole */
  const NORM = new Map();
  T.src = {};
  T.glsl = s => {
    const c = NORM.get(s);
    if (c) return c;
    const out = [];
    for (const l of s
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, '')
      .split('\n')) {
      const t = l.trim();
      if (!t || t.startsWith('#define SHADER_NAME')) continue;
      if (t[0] === '#') out.push('\n' + t.replace(/\s+/g, ' ') + '\n');
      else
        for (const m of t.matchAll(
          /(\d+\.\d*|\.\d+|\d+(?=[eE]))([eE][-+]?\d+)?[fF]?|[A-Za-z_]\w*|\d+[uU]?|0[xX][\da-fA-F]+[uU]?|<<=|>>=|[-+*/%<>=!&|^]=|\+\+|--|<<|>>|&&|\|\||\^\^|[^\s\w]/g
        ))
          out.push(m[1] ? String(parseFloat(m[0])) + '_f' : m[0]);
    }
    const n = out.join(' ').replace(/(; )+(?=;)/g, ''),
      h = T.hash(n);
    T.src[h] = n;
    NORM.set(s, h);
    return h;
  };
  const unfold = (s, C) =>
    s.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (m, n) => {
      if (C[n] === undefined) throw new Error('unknown shader chunk ' + n);
      return unfold(C[n], C);
    });
  const SKIP = new Set([
    'uuid',
    'id',
    'version',
    'userData',
    '_listeners',
    'uniforms',
    'vertexShader',
    'fragmentShader',
    'onBeforeCompile',
    'onBeforeRender',
    'customProgramCacheKey',
    '_pid',
    'name',
    'type',
    'uniformsGroups',
    'index0AttributeName',
    'defaultAttributeValues',
  ]);
  T.material = (m, THREE) => {
    const L = THREE.ShaderLib,
      lib = {
        MeshStandardMaterial: L.physical,
        MeshPhysicalMaterial: L.physical,
        MeshBasicMaterial: L.basic,
        MeshLambertMaterial: L.lambert,
        MeshPhongMaterial: L.phong,
        MeshDepthMaterial: L.depth,
        MeshNormalMaterial: L.normal,
        PointsMaterial: L.points,
        LineBasicMaterial: L.basic,
        SpriteMaterial: L.sprite,
      }[m.type],
      s = {
        uniforms: {},
        vertexShader: lib ? lib.vertexShader : m.vertexShader || '',
        fragmentShader: lib ? lib.fragmentShader : m.fragmentShader || '',
        defines: m.defines,
      };
    m.onBeforeCompile(s, W().renderer);
    const U = { ...(m.uniforms || {}), ...s.uniforms },
      C = THREE.ShaderChunk,
      v = T.glsl(unfold(s.vertexShader, C)),
      f = T.glsl(unfold(s.fragmentShader, C)),
      P = {};
    for (const k in m)
      if (!SKIP.has(k) && typeof m[k] !== 'function' && !k.startsWith('is')) {
        const q = flat(m[k]);
        if (q !== undefined) P[k] = q;
      }
    const u = {};
    for (const k in U) u[k] = flat(U[k].value);
    return {
      v,
      f,
      props: P,
      uniforms: u,
      ck: m.customProgramCacheKey?.toString() === THREE.Material.prototype.customProgramCacheKey.toString() ? '' : m.customProgramCacheKey(),
    };
  };
  /** every material the engine holds: the table of the engine, the scene, and whatever hangs on the world (picture effects, spare ones) */
  T.materials = () => {
    const h = W(),
      seen = new Map(),
      table = typeof h.materialTable === 'function' ? h.materialTable() : h._matCache || h.mats;
    if (!table?.size) throw new Error('no table of materials: expected house.materialTable(), house._matCache or house.mats');
    for (const [k, m] of table) seen.set(m, { key: k, from: 'table' });
    const users = new Map();
    h.scene.traverse(o => {
      for (const m of [o.material].flat())
        if (m) {
          if (!users.has(m)) users.set(m, []);
          users.get(m).push(o.name || o.type);
        }
    });
    for (const [m, L] of users) if (!seen.has(m)) seen.set(m, { key: `${m.type}|${m.name}|${[...new Set(L)].sort().slice(0, 3)}`, from: 'scene' });
    const done = new Set([window, document, h.scene, h.renderer]),
      Q = [[h, 'house', 0]];
    while (Q.length) {
      const [o, p, d] = Q.shift();
      if (!o || typeof o !== 'object' || done.has(o) || ArrayBuffer.isView(o) || o instanceof Node || o instanceof ArrayBuffer) continue;
      done.add(o);
      if (o.isMaterial) {
        if (!seen.has(o)) seen.set(o, { key: `${o.type}|${o.name}|${p}`, from: 'engine' });
        continue;
      }
      if ((o.isObject3D && d > 1 && !o.isMesh) || o.isTexture || o.isBufferGeometry || d > 7) continue;
      if (o instanceof Map || o instanceof Set) {
        if (o.size > 3000) continue;
        let i = 0;
        for (const e of o) Q.push([Array.isArray(e) ? e[1] : e, p + '#' + i++, d + 1]);
        continue;
      }
      if (Array.isArray(o) && o.length > 3000) continue;
      for (const k of Object.keys(o)) {
        if (k === 'parent' || k === 'objects' || k === 'manifest' || k === 'M') continue;
        let v;
        try {
          v = o[k];
        } catch {
          continue;
        }
        if (v && typeof v === 'object') Q.push([v, p + '.' + k, d + 1]);
      }
    }
    return seen;
  };
  const digest = r => ({ src: r.v + r.f, props: T.hash(JSON.stringify(r.props)), uni: T.hash(JSON.stringify(r.uniforms)) });
  /** all materials -> { key: {src, props, uni} }; the full records stay here for T.record(key) */
  T.dump = async () => {
    const THREE = await T.three(),
      R = (T.rec = {}),
      out = {},
      by = {},
      looks = {};
    T.nameTextures();
    const props = W().renderer.properties;
    for (const [m, i] of T.materials()) {
      let k = i.key,
        n = 2;
      while (R[k]) k = i.key + '~' + n++;
      const r = (R[k] = T.material(m, THREE));
      r.from = i.from;
      r.name = m.name;
      r.type = m.type;
      r.room = m.userData?.room ?? m.userData?.state ?? null;
      r.atlas = m.userData?.atlas ?? null;
      const pg = props.get(m).programs;
      r.programs = pg ? [...pg.keys()].map(T.hash) : [];
      r.drawn = T.drawn(m, props);
      for (const q of r.programs) ((by[q] ||= {})[r.v + r.f] ||= []).push(k);
      if (r.ck) {
        const sig = T.hash(
          [
            m.type,
            r.ck,
            ...['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'lightMap', 'alphaMap'].map(q => (m[q] ? 1 + m[q].channel : 0)),
            m.side,
            m.alphaTest > 0,
            m.alphaToCoverage,
            m.transparent,
            m.vertexColors,
            m.blending,
          ].join()
        );
        ((looks[sig] ||= {})[r.v + r.f] ||= []).push(k);
      }
      out[k] = { ...digest(r), drawn: r.drawn, from: r.from, canon: [r.type, r.name, r.room, r.atlas].join('|') };
    }
    // two materials with one program key but different source: three.js would give both the shader of whichever came first
    const clash = (g, how) =>
      Object.entries(g)
        .filter(([, s]) => Object.keys(s).length > 1)
        .map(([, s]) => ({ how, sets: Object.values(s).map(L => L.slice(0, 4)), src: Object.keys(s) }));
    return { mats: out, clashes: [...clash(by, 'shares a compiled program'), ...clash(looks, 'same customProgramCacheKey and same features')] };
  };
  /** the text of the program a material is really drawn with: another one than its own where two materials share a key */
  const DRAWN = new Map();
  T.drawn = (m, props) => {
    const p = props.get(m).currentProgram;
    if (!p) return null;
    let d = DRAWN.get(p);
    if (!d) {
      const gl = W().renderer.getContext(),
        S = gl.getAttachedShaders(p.program) || [],
        of = t => S.find(s => gl.getShaderParameter(s, gl.SHADER_TYPE) === t);
      DRAWN.set(p, (d = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map(t => T.glsl(gl.getShaderSource(of(t)))).join()));
    }
    return d;
  };
  T.record = k => T.rec[k];
  /** the finished source of every program as the driver has it, defines included */
  T.programs = () => {
    const r = W().renderer,
      gl = r.getContext(),
      out = [];
    T.prog = {};
    const now = new Set();
    for (const m of T.materials().keys()) {
      const p = r.properties.get(m).currentProgram;
      if (p) now.add(p);
    }
    for (const p of r.info.programs) {
      const S = gl.getAttachedShaders(p.program) || [],
        v = S.find(s => gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.VERTEX_SHADER),
        f = S.find(s => gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER);
      out.push({
        name: p.name,
        v: v ? T.glsl(gl.getShaderSource(v)) : '',
        f: f ? T.glsl(gl.getShaderSource(f)) : '',
        used: p.usedTimes,
        now: now.has(p),
      });
    }
    return out;
  };
  T.source = h => T.src[h];
  // ------------------------------------------------------------------ light
  T.light = () => {
    const h = W(),
      s = h.scene,
      L = [];
    s.traverse(o => {
      if (o.isLight) {
        const q = o.shadow;
        L.push({
          type: o.type,
          color: o.color.toArray(),
          intensity: o.intensity,
          at: o.position.toArray(),
          to: o.target?.position.toArray(),
          layers: o.layers.mask,
          shadow: q && {
            bias: q.bias,
            normalBias: q.normalBias,
            radius: q.radius,
            size: q.mapSize.toArray(),
            map: q.map ? [q.map.width, q.map.height] : null,
            cam: ['left', 'right', 'top', 'bottom', 'near', 'far'].map(k => q.camera[k]),
          },
        });
      }
    });
    return {
      exposure: h.renderer.toneMappingExposure,
      bias: h.exposureBias,
      clear: h.renderer.getClearColor(new L0()).toArray(),
      fog: s.fog ? { color: s.fog.color.toArray(), density: s.fog.density } : null,
      uniforms: Object.fromEntries(Object.entries(h.u).map(([k, u]) => [k, isTex(u.value) || u.value === null ? 'texture' : flat(u.value)])),
      lights: L,
    };
  };
  class L0 {
    set() {
      return this;
    }
    copy(c) {
      this.r = c.r;
      this.g = c.g;
      this.b = c.b;
      return this;
    }
    toArray() {
      return [this.r, this.g, this.b];
    }
  }
  /** the numbers of every material right now; T.values(name, keys) gives them back */
  T.keep = async name => {
    const THREE = await T.three(),
      S = ((T.kept ||= {})[name] = {}),
      out = {};
    for (const [m, i] of T.materials()) {
      let k = i.key,
        n = 2;
      while (S[k]) k = i.key + '~' + n++;
      const r = T.numbers(m, THREE);
      S[k] = r;
      out[k] = T.hash(JSON.stringify(r));
    }
    return out;
  };
  T.uniforms = m => {
    const c = (T.uniCache ||= new WeakMap());
    let U = c.get(m);
    if (!U) {
      const { vertexShader, fragmentShader } = THREE.ShaderLib.physical,
        s = { uniforms: {}, vertexShader, fragmentShader };
      m.onBeforeCompile(s, W().renderer);
      c.set(m, (U = { ...(m.uniforms || {}), ...s.uniforms }));
    }
    return U;
  };
  T.numbers = m => {
    const U = T.uniforms(m),
      o = {};
    for (const k in U) {
      const v = U[k].value;
      if (v !== null && !isTex(v)) o[k] = flat(v);
    }
    for (const k of ['emissiveIntensity', 'opacity', 'envMapIntensity', 'roughness', 'metalness', 'visible']) if (k in m) o['.' + k] = m[k];
    for (const k of ['color', 'emissive']) if (m[k]) o['.' + k] = m[k].toArray();
    return Object.fromEntries(Object.entries(o).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  };
  T.values = (name, k) => T.kept[name][k];
  // ------------------------------------------------------------------ scene
  T.meshes = () => {
    const h = W(),
      out = [],
      G = (T.geoCache ||= new Map()),
      rows = (T.rows = []),
      mk = new Map(),
      look = m => {
        if (!m) return null;
        let r = mk.get(m);
        if (!r) {
          const u = T.uniforms(m),
            t = [];
          for (const k in u) for (const v of [u[k]?.value].flat()) if (isTex(v)) t.push(T.tex(v));
          const P = {};
          for (const k in m)
            if (!SKIP.has(k) && typeof m[k] !== 'function' && !k.startsWith('is')) {
              const q = flat(m[k]);
              if (q !== undefined) P[k] = q;
            }
          delete P.clippingPlanes;
          mk.set(m, (r = `${m.type} ${m.name} settings ${T.hash(JSON.stringify(P))} textures ${T.hash(t.sort().join())}`));
        }
        return r;
      };
    h.scene.updateMatrixWorld(true);
    const geo = g => {
      let r = G.get(g);
      if (r) return r;
      r = { tris: (g.index ? g.index.count : g.attributes.position?.count || 0) / 3 };
      const arr = a => {
        const q = a.isInterleavedBufferAttribute ? a.data.array : a.array;
        return `${a.itemSize}${a.normalized ? 'n' : ''}${a.isInterleavedBufferAttribute ? 'i' + a.offset : ''}x${a.count}:${q.constructor.name}#${T.bytes(q)}`;
      };
      r.index = g.index ? arr(g.index) : null;
      r.range = [g.drawRange.start, g.drawRange.count === Infinity ? -1 : g.drawRange.count];
      r.groups = g.groups.length;
      r.attr = Object.fromEntries(
        Object.keys(g.attributes)
          .sort()
          .map(k => [k, arr(g.attributes[k])])
      );
      G.set(g, r);
      return r;
    };
    h.scene.traverse(o => {
      if (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite) return;
      let vis = true;
      for (let p = o; p; p = p.parent) vis &&= p.visible;
      const g = geo(o.geometry),
        M = [o.material].flat(),
        r = {
          name: o.name,
          type: o.type,
          tris: g.tris,
          index: g.index,
          range: g.range,
          groups: g.groups,
          ...Object.fromEntries(Object.entries(g.attr).map(([k, v]) => ['attr ' + k, v])),
          matrix: o.matrixWorld.toArray(),
          layers: o.layers.mask,
          renderOrder: o.renderOrder,
          castShadow: o.castShadow,
          receiveShadow: o.receiveShadow,
          visible: vis,
          culled: o.frustumCulled,
          material: M.map(look).join(),
        };
      if (o.isInstancedMesh) {
        r.count = o.count;
        r.instances = T.bytes(o.instanceMatrix.array);
        r.instanceColor = o.instanceColor ? T.bytes(o.instanceColor.array) : null;
      }
      rows.push(r);
    });
    for (const r of rows) {
      const { material, visible, ...q } = r;
      q.matrix = r.matrix.map(v => Math.round(v * 1e6));
      out.push([
        r.name,
        T.hash(JSON.stringify([q, visible, material])),
        T.hash(JSON.stringify([r.index, r.tris, r['attr position'], r['attr uv'], r.instances, q.matrix])),
      ]);
    }
    return out;
  };
  T.rowsAt = L => L.map(i => T.rows[i]);
  /** things that are not drawn but matter: collision, doors, rooms, movable parts, objects one can point at */
  T.model = () => {
    const h = W(),
      box = b => b && [b.min, b.max].flatMap(v => v.toArray()),
      o = {};
    for (const [k, m] of h.colliders ? Object.entries(h.colliders) : [['one', h.collider]])
      o['collider ' + k] = { points: m.geometry.attributes.position.count, bytes: T.bytes(m.geometry.attributes.position.array) };
    for (const q of h.objects?.values?.() || [])
      o['object ' + q.name + (q.state ? '/' + q.state : '')] = {
        box: box(q.box),
        category: q.category,
        room: q.room,
        parts: q.parts?.length,
        tris: q.parts?.reduce((a, p) => a + p.count, 0) / 3,
        moves: !!q.node,
      };
    for (const [n, d] of h.doors || [])
      o['door ' + n] = {
        box: box(d.box),
        rooms: d.rooms,
        type: d.type,
        angle: d.angle,
        slide: d.slide,
        closet: d.closet,
        followers: d.followers?.length,
      };
    for (const [n, g] of h.movers || [])
      o['mover ' + n] = { type: g.type, k: g.k, to: g.to, speed: g.speed, state: g.state, parts: g.parts.map(p => p.name) };
    for (const [n, r] of Object.entries(h.rooms || {}))
      o['room ' + n] = {
        label: r.label,
        kind: r.kind,
        floor: r.floor,
        y: r.y,
        top: r.top,
        area: r.area,
        polygon: r.polygon,
        spawn: r.spawn,
        visible: r.visible,
        seats: r.seats,
      };
    return o;
  };
  // ------------------------------------------------------------------ movement
  T.listen = () => {
    const h = W();
    T.events = [];
    if (h.__heard) return;
    h.__heard = true;
    const was = h.dispatchEvent;
    h.dispatchEvent = function (e) {
      if (T.events) {
        const q = {};
        for (const [k, v] of Object.entries(e)) if (['string', 'number', 'boolean'].includes(typeof v) && k !== 'target') q[k] = v;
        T.events.push(q);
      }
      return was.call(this, e);
    };
  };
  T.state = () => {
    const h = W(),
      p = h.player,
      c = h.camera,
      o = {
        pos: p.pos.toArray(),
        vel: p.vel.toArray(),
        yaw: p.yaw,
        pitch: p.pitch,
        cam: c.position.toArray(),
        quat: c.quaternion.toArray(),
        fov: c.fov,
        mode: h.mode,
        grounded: p.grounded,
        crouching: p.crouching,
      };
    if (h.rooms && 'room' in h) {
      o.room = h.room;
      o.seen = [...h.visibleRooms].sort().join();
    }
    if (h.doors?.size) o.doors = [...h.doors.values()].map(d => d.open);
    if (h.elevator) o.lift = [h.elevator.y, +h.elevator.moving, h.elevator.floor];
    if ('state' in h) {
      o.state = h.state;
      o.blend = h._k;
    }
    if (h.movers) o.movers = [...h.movers.values()].flatMap(g => [g.k, g.to]);
    if (h.flames) o.flames = h.flames.map(f => +f.on);
    if (h.orbit) o.orbit = [h.orbit.yaw, h.orbit.pitch, h.orbit.dist, ...h.orbit.target.toArray()];
    if (window.tour) o.tour = [+tour.active, tour.time];
    o.exposure = h.renderer.toneMappingExposure;
    return o;
  };
  T.key = (code, down = true) => {
    const c = W().renderer.domElement;
    c.dispatchEvent(
      new KeyboardEvent(down ? 'keydown' : 'keyup', {
        code,
        key: code.replace(/^Key/, '').toLowerCase(),
        bubbles: true,
        cancelable: true,
        ctrlKey: down && code.startsWith('Control'),
      })
    );
  };
})();
