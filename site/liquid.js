// The hero's background: soft grey light drifting on black, like a lit sheet of liquid metal seen
// through frosted glass. Slow and low in contrast, so it gives the glass window something to show
// without pulling the eye; it leans a little toward the pointer.
// One fragment shader on a half-resolution canvas; it pauses when the hero is off screen.
;(() => {
  const hero = document.querySelector('.hero')
  const canvas = document.createElement('canvas')
  canvas.className = 'liquid'
  canvas.setAttribute('aria-hidden', 'true')
  hero.prepend(canvas)

  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false })
  if (!gl) return canvas.remove()

  const still = document.documentElement.classList.contains('still')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  const vert = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'
  const frag = `
    precision highp float;
    uniform vec2 res;
    uniform float t;
    uniform vec2 mouse;
    uniform float pull;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 3; i++) { v += a * noise(p); p = r * p * 2.03; a *= 0.5; }
      return v;
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / res.y;
      vec2 p = uv * 0.85;
      float T = t * 0.018;

      // The pointer warms the light under it a little; it's chased, so it never jumps.
      vec2 m = mouse / res.y * 0.85;
      float d = length(p - m);
      float glow = exp(-d * d * 6.0) * pull;

      vec2 q = vec2(fbm(p * 1.1 + vec2(0.0, T)), fbm(p * 1.1 + vec2(4.1, 2.7) - T * 0.8));
      float f = fbm(p + 1.2 * q + vec2(T * 0.3, 0.0));

      // Two broad, smooth bands of light across the field: no hard edges, no colour split.
      float band = 0.5 + 0.5 * sin(f * 6.2832 * 1.6 + 1.2);
      float light = pow(band, 3.0) * 0.8 + glow * 0.12;
      vec3 col = vec3(light) * vec3(0.94, 0.96, 1.0);

      // Quiet under the text on the left; most of the light sits behind the window. It fades out
      // toward the hero's foot, so the page below meets black, not an edge.
      vec2 s = gl_FragCoord.xy / res;
      float room = smoothstep(0.2, 0.75, s.x) * smoothstep(0.0, 0.45, s.y);

      col *= room * 0.32;
      gl_FragColor = vec4(col + vec3(0.0353), 1.0); // 0.0353 is --bg-page (#090909)
    }
  `

  const compile = (type, src) => {
    const sh = gl.createShader(type)
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    return sh
  }
  const prog = gl.createProgram()
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vert))
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return canvas.remove()
  gl.useProgram(prog)

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'p')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

  const u = (name) => gl.getUniformLocation(prog, name)
  const uRes = u('res')
  const uT = u('t')
  const uMouse = u('mouse')
  const uPull = u('pull')

  const SCALE = 0.5 // the field is soft; half resolution is indistinguishable and four times cheaper
  function resize() {
    const r = canvas.getBoundingClientRect()
    canvas.width = Math.max(1, Math.round(r.width * SCALE))
    canvas.height = Math.max(1, Math.round(r.height * SCALE))
    gl.viewport(0, 0, canvas.width, canvas.height)
  }
  resize()
  addEventListener('resize', () => {
    resize()
    if (!running) draw(performance.now())
  })

  // The pointer is chased, not followed, so the flow eases toward it.
  const target = { x: 0.7, y: 0.6, pull: 0 }
  const now = { x: 0.7, y: 0.6, pull: 0 }
  hero.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect()
    target.x = (e.clientX - r.left) / r.width
    target.y = 1 - (e.clientY - r.top) / r.height
    target.pull = 1
  })
  hero.addEventListener('pointerleave', () => (target.pull = 0))

  const start = performance.now() - 40000 // start mid-flow, not from the noise's origin
  function draw(time) {
    for (const k of ['x', 'y', 'pull']) now[k] += (target[k] - now[k]) * 0.035
    gl.uniform2f(uRes, canvas.width, canvas.height)
    gl.uniform1f(uT, (time - start) / 1000)
    gl.uniform2f(uMouse, now.x * canvas.width, now.y * canvas.height)
    gl.uniform1f(uPull, now.pull)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  let running = false
  let visible = true
  const loop = (time) => {
    if (!running) return
    draw(time)
    requestAnimationFrame(loop)
  }
  const update = () => {
    const should = visible && !document.hidden && !reduced && !still
    if (should && !running) {
      running = true
      requestAnimationFrame(loop)
    } else if (!should) running = false
  }
  draw(performance.now())
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    update()
  }).observe(hero)
  document.addEventListener('visibilitychange', update)
})()
