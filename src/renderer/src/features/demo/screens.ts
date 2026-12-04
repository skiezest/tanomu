import type { Attachment } from '@shared/types'

/**
 * Stand-in simulator screenshots for the demo's fictional app, drawn as SVG at an
 * iPhone's 3x pixel size. Each one is a plausible screen of the task it belongs to.
 */

export type DemoScreen = 'widget' | 'recipe' | 'timer' | 'planner' | 'list' | 'import' | 'search'

const W = 390
const H = 844
const INK = '#141414'
const MUTED = '#8a8a8a'
const CARD = '#f2f1ee'
const PAPER = '#fbfaf7'
const ACCENT = '#e0612f'
const GREEN = '#3f9a5b'

export function demoScreenshot(screen: DemoScreen, dark = false, at: string): Attachment {
  const svg = frame(BODIES[screen](dark), dark)
  return {
    id: `shot-${screen}-${dark ? 'dark' : 'light'}-${at}`,
    name: `${screen}${dark ? '-dark' : ''}.png`,
    mime: 'image/svg+xml',
    size: svg.length,
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    kind: 'screenshot',
    createdAt: at,
  }
}

const text = (x: number, y: number, size: number, fill: string, value: string, weight = 400, anchor = 'start') =>
  `<text x="${x}" y="${y}" fill="${fill}" font-family="Inter, -apple-system, system-ui" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${value}</text>`
const rect = (x: number, y: number, w: number, h: number, r: number, fill: string, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`

function frame(body: string, dark: boolean): string {
  const bg = dark ? '#0d0d0d' : PAPER
  const fg = dark ? '#f4f4f4' : INK
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 3}" height="${H * 3}" viewBox="0 0 ${W} ${H}">
  ${rect(0, 0, W, H, 0, bg)}
  ${text(32, 34, 16, fg, '9:41', 600)}
  ${rect(W - 62, 23, 26, 12, 3, 'none', `stroke="${fg}" stroke-width="1.2"`)}${rect(W - 60, 25, 19, 8, 1.5, fg)}
  ${body}
  ${rect(W / 2 - 67, H - 13, 134, 5, 2.5, fg)}
</svg>`
}

const palette = (dark: boolean) => ({
  fg: dark ? '#f4f4f4' : INK,
  muted: MUTED,
  card: dark ? '#1c1c1c' : CARD,
  line: dark ? '#2a2a2a' : '#e4e2dc',
})

const BODIES: Record<DemoScreen, (dark: boolean) => string> = {
  widget(dark) {
    const p = palette(dark)
    const wallpaper = dark ? '#1d2a24' : '#cfe0d4'
    return `${rect(0, 0, W, H, 0, wallpaper)}
    ${rect(24, 80, 342, 160, 24, dark ? '#151515' : '#ffffff')}
    ${text(44, 112, 13, ACCENT, 'PANTRY', 700)}
    ${text(44, 140, 20, p.fg, 'Running low', 700)}
    ${['Olive oil', 'Eggs', 'Basmati rice'].map((item, i) => `${rect(44, 156 + i * 26, 8, 8, 4, i === 0 ? ACCENT : '#d9a441')}${text(60, 164 + i * 26, 14, p.fg, item)}${text(346, 164 + i * 26, 13, MUTED, ['1 left', '2 left', '¼ bag'][i], 400, 'end')}`).join('')}
    ${rect(24, 260, 160, 160, 24, dark ? '#151515' : '#ffffff')}
    ${text(42, 292, 13, GREEN, 'TONIGHT', 700)}
    ${text(42, 320, 17, p.fg, 'Lemon orzo', 700)}
    ${text(42, 342, 17, p.fg, 'with peas', 700)}
    ${text(42, 400, 13, MUTED, '25 min · 4 servings')}
    ${rect(206, 260, 160, 160, 24, dark ? '#151515' : '#ffffff')}
    ${text(224, 292, 13, ACCENT, 'PANTRY', 700)}
    ${text(224, 344, 44, p.fg, '3', 700)}
    ${text(224, 372, 14, MUTED, 'items running low')}
    ${[0, 1, 2, 3].map((i) => `${rect(24 + i * 90, 470, 64, 64, 15, ['#e0612f', '#3f9a5b', '#2b2b2b', '#d9a441'][i])}`).join('')}
    ${[0, 1, 2, 3].map((i) => text(56 + i * 90, 556, 12, dark ? '#e6e6e6' : '#1b1b1b', ['Kettle', 'Fitness', 'Camera', 'Notes'][i], 500, 'middle')).join('')}`
  },

  recipe(dark) {
    const p = palette(dark)
    return `<defs><linearGradient id="hero" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9a15f"/><stop offset="1" stop-color="#b84f25"/></linearGradient></defs>
    ${rect(0, 0, W, 330, 0, 'url(#hero)')}
    <circle cx="300" cy="160" r="96" fill="#f6e3c4" opacity="0.9"/><circle cx="300" cy="160" r="70" fill="#f2c46d"/><circle cx="276" cy="140" r="14" fill="#7aa35a"/><circle cx="318" cy="182" r="12" fill="#7aa35a"/>
    ${rect(20, 56, 36, 36, 18, 'rgba(0,0,0,0.25)')}${text(38, 80, 18, '#fff', '‹', 600, 'middle')}
    ${text(24, 300, 30, '#ffffff', 'Lemon orzo with peas', 700)}
    ${rect(24, 356, 98, 30, 15, p.card)}${text(73, 376, 13, p.fg, '25 min', 600, 'middle')}
    ${rect(130, 356, 112, 30, 15, p.card)}${text(186, 376, 13, p.fg, '4 servings', 600, 'middle')}
    ${rect(250, 356, 90, 30, 15, p.card)}${text(295, 376, 13, p.fg, 'Easy', 600, 'middle')}
    ${text(24, 430, 20, p.fg, 'Ingredients', 700)}
    ${['200 g orzo', '150 g frozen peas', '1 lemon, zest and juice', '30 g parmesan', '2 tbsp olive oil'].map((item, i) => `${rect(24, 450 + i * 46, 342, 1, 0, p.line)}${rect(24, 466 + i * 46, 18, 18, 5, 'none', `stroke="${MUTED}" stroke-width="1.5"`)}${text(54, 480 + i * 46, 16, p.fg, item)}`).join('')}
    ${rect(24, 744, 342, 54, 27, p.fg)}${text(195, 777, 17, dark ? INK : '#fff', 'Start cooking', 600, 'middle')}`
  },

  timer(dark) {
    const lock = dark ? '#0a0a0a' : '#2a2a2a'
    return `${rect(0, 0, W, H, 0, lock)}
    ${text(195, 150, 84, '#ffffff', '9:41', 300, 'middle')}
    ${text(195, 186, 18, '#cfcfcf', 'Thursday 12 November', 500, 'middle')}
    ${rect(16, 520, 358, 150, 26, 'rgba(30,30,30,0.92)')}
    ${rect(36, 544, 30, 30, 8, ACCENT)}${text(51, 565, 16, '#fff', 'K', 700, 'middle')}
    ${text(78, 564, 15, '#ffffff', 'Lemon orzo · step 3 of 5', 600)}
    ${text(36, 618, 40, '#ffffff', '04:12', 600)}
    ${text(36, 646, 14, '#bdbdbd', 'Simmer until the orzo is tender')}
    ${rect(220, 594, 134, 8, 4, '#3a3a3a')}${rect(220, 594, 92, 8, 4, ACCENT)}
    ${text(354, 628, 13, '#bdbdbd', 'Next: stir in peas', 500, 'end')}
    ${rect(16, 684, 358, 64, 22, 'rgba(30,30,30,0.85)')}
    ${text(36, 712, 13, '#bdbdbd', 'RICE · step 1 of 2')}${text(36, 734, 18, '#ffffff', '11:30', 600)}
    ${rect(220, 714, 134, 8, 4, '#3a3a3a')}${rect(220, 714, 30, 8, 4, GREEN)}`
  },

  planner(dark) {
    const p = palette(dark)
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    const meals = ['Lemon orzo', 'Tacos', 'Leftovers', 'Ramen', 'Pizza night', 'Shakshuka', 'Roast chicken']
    return `${text(24, 104, 32, p.fg, 'This week', 700)}
    ${text(24, 130, 15, MUTED, '7 dinners · 23 groceries')}
    ${days.map((d, i) => `${rect(24, 156 + i * 82, 342, 70, 18, p.card)}${text(44, 186 + i * 82, 13, i === 3 ? ACCENT : MUTED, d.toUpperCase(), 700)}${text(44, 208 + i * 82, 17, p.fg, meals[i], 600)}${rect(306, 170 + i * 82, 44, 44, 12, ['#e9a15f', '#d9a441', '#9a9a9a', '#b84f25', '#e0612f', '#c9553a', '#8c6a3f'][i])}`).join('')}`
  },

  list(dark) {
    const p = palette(dark)
    const aisles: [string, string[]][] = [
      ['Produce', ['Lemons', 'Spring onions', 'Baby spinach']],
      ['Dairy', ['Parmesan', 'Greek yogurt']],
      ['Pantry', ['Orzo', 'Chickpeas', 'Smoked paprika']],
    ]
    let y = 150
    const rows = aisles
      .map(([aisle, items]) => {
        const head = text(24, y, 13, MUTED, aisle.toUpperCase(), 700)
        y += 14
        const body = items
          .map((item, i) => {
            const row = `${rect(24, y, 342, 48, 0, 'none')}${rect(24, y + 14, 20, 20, 10, i === 0 && aisle === 'Produce' ? GREEN : 'none', `stroke="${i === 0 && aisle === 'Produce' ? GREEN : MUTED}" stroke-width="1.5"`)}${text(56, y + 30, 16, i === 0 && aisle === 'Produce' ? MUTED : p.fg, item)}${rect(56, y + 47, 310, 1, 0, p.line)}`
            y += 48
            return row
          })
          .join('')
        y += 30
        return head + body
      })
      .join('')
    return `${text(24, 104, 32, p.fg, 'Groceries', 700)}${text(366, 104, 15, ACCENT, 'Share', 600, 'end')}${rows}`
  },

  import(dark) {
    const p = palette(dark)
    return `${rect(0, 0, W, H, 0, dark ? '#000' : '#e9e9e9')}
    ${rect(0, 300, W, H - 300, 22, dark ? '#1a1a1a' : '#ffffff')}
    ${rect(W / 2 - 18, 310, 36, 5, 2.5, '#bdbdbd')}
    ${text(24, 362, 20, p.fg, 'Save to Kettle', 700)}
    ${rect(24, 386, 342, 120, 16, p.card)}
    ${rect(40, 402, 88, 88, 12, '#e9a15f')}
    ${text(144, 428, 17, p.fg, 'Smoky chickpea stew', 600)}
    ${text(144, 452, 14, MUTED, 'seriouslygoodfood.example')}
    ${text(144, 478, 14, GREEN, '12 ingredients · 6 steps found', 500)}
    ${['Ingredients', 'Steps', 'Photo', 'Servings: 4'].map((row, i) => `${text(24, 548 + i * 44, 16, p.fg, row)}${text(366, 548 + i * 44, 16, GREEN, '✓', 600, 'end')}${rect(24, 562 + i * 44, 342, 1, 0, p.line)}`).join('')}
    ${rect(24, 744, 342, 54, 27, ACCENT)}${text(195, 777, 17, '#fff', 'Save recipe', 600, 'middle')}`
  },

  search(dark) {
    const p = palette(dark)
    return `${text(24, 104, 32, p.fg, 'Search', 700)}
    ${rect(24, 124, 342, 42, 12, p.card)}${text(48, 151, 16, p.fg, 'chickp')}
    ${['Smoky chickpea stew', 'Chickpea & spinach curry', 'Crispy chickpeas', 'Hummus, three ways', 'Chickpea salad wraps'].map((r, i) => `${rect(24, 190 + i * 76, 56, 56, 12, ['#e9a15f', '#d9a441', '#b84f25', '#c9b38a', '#7aa35a'][i])}${text(94, 214 + i * 76, 16, p.fg, r, 600)}${text(94, 236 + i * 76, 13, MUTED, `${[35, 30, 20, 15, 10][i]} min`)}`).join('')}
    ${text(24, 600, 13, MUTED, '5 results in 38 ms', 500)}`
  },
}
