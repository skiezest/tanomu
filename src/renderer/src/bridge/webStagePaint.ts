/**
 * Paints the web preview's demo Stage: a small web app, a phone screen and a
 * Screen Sharing window onto another Mac, as JPEG frames (base64). Only used by
 * the in-browser bridge (see webStage.ts).
 */

export const BROWSER_SIZE = { width: 1280, height: 800 }
export const SIMULATOR_SIZE = { width: 402, height: 874 }
export const MAC_SIZE = { width: 1280, height: 828 }

export interface MacScene {
  url: string
  focus: boolean
  pressed: boolean
  connected: boolean
}

export interface BrowserScene {
  name: string
  focus?: 'name' | 'email'
  digest: boolean
  pressed: boolean
  saved: boolean
  /** How far the page is scrolled, in CSS pixels. */
  scroll: number
}

export interface SimulatorScene {
  page: number
  /** A long press opened the card's menu. */
  menu: boolean
  pinned: boolean
  /** Text typed into the search field. */
  query: string
}

const FONT = '"InterVariable", "Inter", system-ui, sans-serif'

function canvas(width: number, height: number, scale: number) {
  const element = document.createElement('canvas')
  element.width = width * scale
  element.height = height * scale
  const context = element.getContext('2d')!
  context.scale(scale, scale)
  context.textBaseline = 'middle'
  return { element, context }
}

function toJpeg(element: HTMLCanvasElement): string {
  return element.toDataURL('image/jpeg', 0.86).slice('data:image/jpeg;base64,'.length)
}

function round(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
}

function text(c: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, weight = 450) {
  c.font = `${weight} ${size}px ${FONT}`
  c.fillStyle = color
  c.fillText(value, x, y)
}

export function paintBrowser(scene: BrowserScene, url: string): string {
  const { width, height } = BROWSER_SIZE
  const { element, context: c } = canvas(width, height, 1.5)
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, width, height)

  // App bar and side navigation.
  c.fillStyle = '#fafafa'
  c.fillRect(0, 0, 240, height)
  c.fillStyle = '#ececec'
  c.fillRect(240, 0, 1, height)
  round(c, 24, 22, 24, 24, 6)
  c.fillStyle = '#111111'
  c.fill()
  text(c, 'A', 31, 34.5, 13, '#ffffff', 650)
  text(c, 'Acme', 58, 34, 15, '#111111', 600)
  const nav = ['Overview', 'Projects', 'Settings']
  nav.forEach((item, i) => text(c, item, 32, 92 + i * 34, 14, '#555555'))
  const sub = ['General', 'Profile', 'Notifications', 'Billing']
  sub.forEach((item, i) => {
    const y = 214 + i * 32
    if (item === 'Profile') {
      round(c, 32, y - 14, 192, 28, 6)
      c.fillStyle = '#ededed'
      c.fill()
    }
    text(c, item, 46, y, 13.5, item === 'Profile' ? '#111111' : '#666666', item === 'Profile' ? 550 : 450)
  })

  // The page scrolls under a fixed side navigation.
  c.save()
  c.beginPath()
  c.rect(241, 0, width - 241, height)
  c.clip()
  c.translate(0, -scene.scroll)

  // Header.
  text(c, 'Settings  /  Profile', 300, 64, 13, '#8a8a8a')
  text(c, 'Profile', 300, 116, 30, '#111111', 650)
  text(c, `How you appear to your team. ${new URL(url).host}`, 300, 156, 14.5, '#777777')
  c.fillStyle = '#efefef'
  c.fillRect(300, 196, 920, 1)

  // Fields.
  const field = (label: string, value: string, placeholder: string, y: number, focused: boolean) => {
    text(c, label, 300, y - 26, 13.5, '#333333', 550)
    round(c, 300, y - 22, 680, 44, 8)
    c.fillStyle = '#ffffff'
    c.fill()
    c.lineWidth = focused ? 2 : 1
    c.strokeStyle = focused ? '#111111' : '#dddddd'
    c.stroke()
    text(c, value || placeholder, 316, y, 15, value ? '#111111' : '#a5a5a5')
    if (focused) {
      c.font = `450 15px ${FONT}`
      const caret = 316 + c.measureText(value).width + 1
      c.fillStyle = '#111111'
      c.fillRect(caret, y - 10, 1.5, 20)
    }
  }
  field('Display name', scene.name, 'Your name', 318, scene.focus === 'name')
  field('Email', 'ada@acme.dev', '', 428, scene.focus === 'email')

  text(c, 'Weekly digest', 300, 470, 14.5, '#111111', 550)
  text(c, 'A Monday summary of what shipped.', 300, 494, 13, '#888888')
  round(c, 1000, 458, 48, 24, 12)
  c.fillStyle = scene.digest ? '#111111' : '#dddddd'
  c.fill()
  c.beginPath()
  c.arc(scene.digest ? 1036 : 1012, 470, 9, 0, Math.PI * 2)
  c.fillStyle = '#ffffff'
  c.fill()

  c.fillStyle = '#efefef'
  c.fillRect(300, 548, 920, 1)
  round(c, 990, 582, 112, 36, 8)
  c.fillStyle = scene.pressed ? '#333333' : '#111111'
  c.fill()
  text(c, 'Save changes', 1003, 600, 13.5, '#ffffff', 550)
  round(c, 900, 582, 80, 36, 8)
  c.strokeStyle = '#dddddd'
  c.lineWidth = 1
  c.stroke()
  text(c, 'Cancel', 917, 600, 13.5, '#333333', 500)

  // Below the fold: what scrolling brings into view.
  c.fillStyle = '#efefef'
  c.fillRect(300, 668, 920, 1)
  text(c, 'Danger zone', 300, 708, 14.5, '#111111', 550)
  text(c, 'Delete your account and everything in it.', 300, 732, 13, '#888888')
  round(c, 1068, 702, 112, 34, 8)
  c.strokeStyle = '#f0c4c4'
  c.stroke()
  text(c, 'Delete account', 1080, 719, 13, '#c03a3a', 500)
  c.restore()

  if (scene.saved) {
    round(c, 1040, 718, 200, 48, 10)
    c.fillStyle = '#111111'
    c.fill()
    text(c, '✓  Profile saved', 1062, 742, 14, '#ffffff', 550)
  }
  return toJpeg(element)
}

const PAGES = [
  { title: 'Focus, daily', body: 'Small sessions that add up.' },
  { title: 'Plan the week', body: 'Three priorities, every Monday.' },
  { title: 'Ready when you are', body: 'Turn on reminders to keep going.' },
]

export function paintSimulator(scene: SimulatorScene): string {
  const { width, height } = SIMULATOR_SIZE
  const { element, context: c } = canvas(width, height, 2)
  c.fillStyle = '#0b0b0b'
  c.fillRect(0, 0, width, height)
  text(c, '9:41', 36, 30, 16, '#f2f2f2', 600)
  round(c, 330, 23, 26, 13, 4)
  c.strokeStyle = '#f2f2f2'
  c.lineWidth = 1.2
  c.stroke()
  c.fillStyle = '#f2f2f2'
  c.fillRect(333, 26, 18, 7)

  const page = PAGES[scene.page % PAGES.length]
  text(c, page.title, 28, 132, 32, '#f7f7f7', 700)
  text(c, page.body, 28, 170, 16, '#9a9a9a')

  // Search field.
  round(c, 28, 196, 346, 40, 12)
  c.fillStyle = '#1b1b1b'
  c.fill()
  text(c, scene.query || 'Search sessions', 52, 216, 15, scene.query ? '#f2f2f2' : '#6a6a6a')

  for (let i = 0; i < 2; i++) {
    const top = 256 + i * 186
    round(c, 28, top, 346, 168, 22)
    c.fillStyle = scene.menu && i === 0 ? '#262626' : '#1b1b1b'
    c.fill()
    round(c, 48, top + 20, 44, 44, 12)
    c.fillStyle = '#2b2b2b'
    c.fill()
    if (i === 0 && scene.pinned) text(c, '★', 62, top + 42, 16, '#f2c94c')
    round(c, 48, top + 90, 180 - i * 40, 12, 6)
    c.fillStyle = '#2b2b2b'
    c.fill()
    round(c, 48, top + 114, 240 - i * 60, 12, 6)
    c.fill()
  }

  // A long press lifts the first card's menu over everything else.
  if (scene.menu) {
    c.fillStyle = '#000000a0'
    c.fillRect(0, 444, width, height - 444)
    round(c, 28, 436, 230, 150, 16)
    c.fillStyle = '#2a2a2a'
    c.fill()
    ;['Pin to top', 'Share', 'Delete'].forEach((item, i) => {
      if (i > 0) {
        c.fillStyle = '#3a3a3a'
        c.fillRect(28, 436 + i * 50, 230, 1)
      }
      text(c, item, 48, 461 + i * 50, 16, i === 2 ? '#ff6b6b' : '#f2f2f2', 500)
    })
  }
  PAGES.forEach((_, i) => {
    c.beginPath()
    c.arc(185 + i * 16, 740, 3.5, 0, Math.PI * 2)
    c.fillStyle = i === scene.page % PAGES.length ? '#f7f7f7' : '#444444'
    c.fill()
  })
  round(c, 24, 768, 354, 44, 22)
  c.fillStyle = '#f7f7f7'
  c.fill()
  c.textAlign = 'center'
  text(c, scene.page % PAGES.length === 2 ? 'Get started' : 'Continue', 201, 790, 16, '#0b0b0b', 600)
  c.textAlign = 'start'
  round(c, 134, 856, 134, 5, 3)
  c.fillStyle = '#f2f2f2'
  c.fill()
  return toJpeg(element)
}

/** Screen Sharing onto a Mac mini: its desktop, with a runner's setup window the agent fills in. */
export function paintMac(scene: MacScene): string {
  const { width, height } = MAC_SIZE
  const { element, context: c } = canvas(width, height, 1.5)

  // Screen Sharing's own title bar.
  c.fillStyle = '#ececec'
  c.fillRect(0, 0, width, 28)
  ;['#ff5f57', '#febc2e', '#28c840'].forEach((color, i) => {
    c.beginPath()
    c.arc(18 + i * 20, 14, 6, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
  })
  c.textAlign = 'center'
  text(c, 'mac-mini', width / 2, 14.5, 13, '#4a4a4a', 600)
  c.textAlign = 'start'
  c.fillStyle = '#d4d4d4'
  c.fillRect(0, 28, width, 1)

  // The remote desktop: wallpaper and menu bar.
  const wallpaper = c.createLinearGradient(0, 29, width, height)
  wallpaper.addColorStop(0, '#2c3e66')
  wallpaper.addColorStop(0.55, '#5b4a86')
  wallpaper.addColorStop(1, '#c0718a')
  c.fillStyle = wallpaper
  c.fillRect(0, 29, width, height - 29)
  c.fillStyle = '#ffffff2e'
  c.fillRect(0, 29, width, 24)
  text(c, '', 16, 41.5, 13, '#ffffff', 600)
  ;['Finder', 'File', 'Edit', 'View', 'Window'].forEach((item, i) => text(c, item, 40 + i * 52, 41.5, 12.5, '#ffffff', i === 0 ? 650 : 450))
  c.textAlign = 'right'
  text(c, 'Tue 17 Nov  16:42', width - 16, 41.5, 12.5, '#ffffff', 500)
  c.textAlign = 'start'

  // The setup window.
  const x = 360
  const y = 200
  const w = 560
  const h = 340
  c.save()
  c.shadowColor = '#0000004d'
  c.shadowBlur = 40
  c.shadowOffsetY = 16
  round(c, x, y, w, h, 12)
  c.fillStyle = '#f6f6f6'
  c.fill()
  c.restore()
  ;['#ff5f57', '#febc2e', '#28c840'].forEach((color, i) => {
    c.beginPath()
    c.arc(x + 20 + i * 20, y + 20, 6, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
  })
  c.textAlign = 'center'
  text(c, 'Runner Setup', x + w / 2, y + 20.5, 13, '#3a3a3a', 600)
  c.textAlign = 'start'
  text(c, 'Connect this Mac to your build server', x + 32, y + 78, 18, '#1d1d1f', 650)
  text(c, 'Builds and tests for your tasks will run here.', x + 32, y + 106, 13, '#6e6e73')

  text(c, 'Server URL', x + 32, y + 148, 12.5, '#3a3a3a', 550)
  round(c, x + 32, y + 160, w - 64, 32, 7)
  c.fillStyle = '#ffffff'
  c.fill()
  c.lineWidth = scene.focus ? 3 : 1
  c.strokeStyle = scene.focus ? '#7aa7f5' : '#d2d2d7'
  c.stroke()
  text(c, scene.url || 'https://', x + 44, y + 176.5, 13.5, scene.url ? '#1d1d1f' : '#a1a1a6')
  if (scene.focus) {
    c.font = `450 13.5px ${FONT}`
    c.fillStyle = '#1d1d1f'
    c.fillRect(x + 44 + c.measureText(scene.url).width + 1, y + 168, 1.2, 17)
  }

  c.beginPath()
  c.arc(x + 40, y + 226, 5, 0, Math.PI * 2)
  c.fillStyle = scene.connected ? '#34c759' : '#c7c7cc'
  c.fill()
  text(c, scene.connected ? 'Connected · ready for builds' : 'Not connected', x + 54, y + 226.5, 13, scene.connected ? '#1d1d1f' : '#6e6e73')

  round(c, x + w - 130, y + h - 60, 98, 30, 7)
  c.fillStyle = scene.pressed ? '#0060d0' : '#007aff'
  c.fill()
  c.textAlign = 'center'
  text(c, scene.connected ? 'Connected' : 'Connect', x + w - 81, y + h - 44.5, 13.5, '#ffffff', 550)
  round(c, x + w - 236, y + h - 60, 92, 30, 7)
  c.fillStyle = '#e8e8ed'
  c.fill()
  text(c, 'Cancel', x + w - 190, y + h - 44.5, 13.5, '#1d1d1f', 500)
  c.textAlign = 'start'
  return toJpeg(element)
}
