import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deviceGeometry, matchDevice } from './device'

test('matches simulator screenshots by their exact pixel size, in either orientation', () => {
  assert.equal(matchDevice(1206, 2622)?.device.name, 'iPhone 17 Pro')
  assert.equal(matchDevice(1179, 2556)?.device.cutout, 'island')
  assert.equal(matchDevice(1170, 2532)?.device.cutout, 'notch')
  assert.equal(matchDevice(1080, 2340)?.device.name, 'iPhone 13 mini')
  assert.equal(matchDevice(2622, 1206)?.landscape, true)
  assert.equal(matchDevice(2064, 2752)?.device.family, 'ipad')
})

test('leaves images that are not a device screen alone', () => {
  assert.equal(matchDevice(1440, 900), undefined, 'a desktop screenshot')
  assert.equal(matchDevice(402, 874), undefined, 'point sizes only match when asked for')
  assert.equal(matchDevice(0, 0), undefined)
})

test('matches the live Stage by points, and near sizes only when loose', () => {
  assert.equal(matchDevice(402, 874, { points: true })?.device.name, 'iPhone 17 Pro')
  assert.equal(matchDevice(1200, 2610), undefined)
  assert.equal(matchDevice(1200, 2610, { loose: true })?.device.family, 'iphone')
  assert.equal(matchDevice(1000, 1000, { loose: true }), undefined, 'a square is no phone')
})

test('wraps the screen in even bezels, with the screen radius scaled to its size', () => {
  const match = matchDevice(1206, 2622)!
  const { outer, screen } = deviceGeometry(match, 402, 874)
  assert.equal(screen.radius, 62)
  assert.equal(screen.left, screen.top, 'a modern iPhone has the same bezel all round')
  assert.equal(outer.width, 402 + screen.left * 2)
  const big = deviceGeometry(match, 1206, 2622)
  assert.equal(big.screen.radius, 186, 'a 3x screenshot has 3x the radius')
})

test('a home-button phone has deep chins and square screen corners; landscape moves the chins to the sides', () => {
  const portrait = matchDevice(750, 1334)!
  const { screen } = deviceGeometry(portrait, 750, 1334)
  assert.equal(screen.radius, 0)
  assert.ok(screen.top > screen.left * 3)
  const landscape = matchDevice(1334, 750)!
  const turned = deviceGeometry(landscape, 1334, 750)
  assert.ok(turned.screen.left > turned.screen.top * 3)
})
