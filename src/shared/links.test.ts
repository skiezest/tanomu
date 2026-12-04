import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NOT_CONNECTED, NO_ACCESS, SERVICE_NAMES, SIGNED_OUT, findLinks, linkFailure, linkLabel, parseLink } from './links'

test('reads Linear issue links, with or without a slug', () => {
  assert.deepEqual(parseLink('https://linear.app/acme/issue/ios-123/fix-the-paywall'), {
    service: 'linear',
    url: 'https://linear.app/acme/issue/ios-123/fix-the-paywall',
    workspace: 'acme',
    issue: 'IOS-123',
  })
  assert.equal(parseLink('https://linear.app/acme/issue/IOS-123')?.service, 'linear')
  assert.equal(parseLink('https://linear.app/acme/project/onboarding-abc123'), undefined)
  assert.equal(parseLink('https://example.com/acme/issue/IOS-123'), undefined)
})

test('reads Slack message links, in and out of threads', () => {
  assert.deepEqual(parseLink('https://acme.slack.com/archives/C024BE91L/p1731400000123456'), {
    service: 'slack',
    url: 'https://acme.slack.com/archives/C024BE91L/p1731400000123456',
    workspace: 'acme',
    channel: 'C024BE91L',
    ts: '1731400000.123456',
    threadTs: undefined,
  })
  const reply = parseLink('https://acme.slack.com/archives/C024BE91L/p1731400000999999?thread_ts=1731400000.123456&cid=C024BE91L')
  assert.equal(reply?.service === 'slack' && reply.threadTs, '1731400000.123456')
  assert.equal(parseLink('https://acme.slack.com/archives/C024BE91L'), undefined)
})

test('finds links in prose, once each, without trailing punctuation', () => {
  const text = `Can you fix https://linear.app/acme/issue/IOS-9/crash. Also see https://linear.app/acme/issue/ios-9 and
  (https://acme.slack.com/archives/C1/p1731400000123456), plus https://google.com`
  const links = findLinks(text)
  assert.equal(links.length, 2)
  assert.equal(links[0].url, 'https://linear.app/acme/issue/IOS-9/crash')
  assert.equal(links[1].service, 'slack')
})

test('reads Notion page links: workspace, bare id, public site, a page opened over a database', () => {
  assert.deepEqual(parseLink('https://www.notion.so/acme/Launch-plan-1a2b3c4d5e6f40718293a4b5c6d7e8f9'), {
    service: 'notion',
    url: 'https://www.notion.so/acme/Launch-plan-1a2b3c4d5e6f40718293a4b5c6d7e8f9',
    page: '1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9',
    name: 'Launch plan',
  })
  const bare = parseLink('https://notion.so/1A2B3C4D5E6F40718293A4B5C6D7E8F9')
  assert.equal(bare?.service === 'notion' && bare.page, '1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9')
  assert.equal(bare && linkLabel(bare), 'Notion page')
  const site = parseLink('https://acme.notion.site/Press-kit-0123456789abcdef0123456789abcdef#section')
  assert.equal(site?.service === 'notion' && site.name, 'Press kit')
  const peek = parseLink('https://www.notion.so/acme/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?v=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&p=cccccccccccccccccccccccccccccccc&pm=s')
  assert.equal(peek?.service === 'notion' && peek.page, 'cccccccc-cccc-cccc-cccc-cccccccccccc')
  assert.equal(peek?.service === 'notion' && peek.name, undefined)
  assert.equal(parseLink('https://www.notion.so/pricing'), undefined)
  assert.equal(parseLink('https://example.com/Launch-plan-1a2b3c4d5e6f40718293a4b5c6d7e8f9'), undefined)
})

test('the same Notion page counts once, whatever the link looks like', () => {
  const links = findLinks('See https://www.notion.so/acme/Launch-plan-1a2b3c4d5e6f40718293a4b5c6d7e8f9 and https://www.notion.so/1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9.')
  assert.equal(links.length, 1)
  assert.equal(SERVICE_NAMES[links[0].service], 'Notion')
})

test('a failed read says which button fixes it', () => {
  assert.deepEqual(linkFailure(`${NOT_CONNECTED}notion`), { state: 'connect' })
  assert.deepEqual(linkFailure(`${SIGNED_OUT}notion`), { state: 'expired' })
  assert.deepEqual(linkFailure(`${NO_ACCESS}notion:Notion couldn’t open this page.`), { state: 'restricted', error: 'Notion couldn’t open this page.' })
  assert.deepEqual(linkFailure('Notion didn’t answer in time.'), { state: 'error', error: 'Notion didn’t answer in time.' })
})
