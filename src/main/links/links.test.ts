import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchLinearIssue, linearImages, linearMarkdown, type LinearIssue } from './linear'
import { fetchSlackThread, slackMarkdown, slackText, slackTitle } from './slack'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const issue: LinearIssue = {
  identifier: 'IOS-12',
  title: 'Paywall crashes on iPad',
  url: 'https://linear.app/acme/issue/IOS-12/paywall-crashes-on-ipad',
  description: 'Steps:\n1. Open paywall\n\n![crash](https://uploads.linear.app/abc/def/shot.png)',
  priorityLabel: 'High',
  createdAt: '2026-11-10T09:30:00.000Z',
  state: { name: 'Todo' },
  assignee: null,
  creator: { name: 'Dana' },
  team: { key: 'IOS', name: 'iOS' },
  project: null,
  cycle: null,
  labels: { nodes: [{ name: 'Bug' }] },
  parent: null,
  children: { nodes: [] },
  relations: { nodes: [] },
  attachments: { nodes: [{ title: 'Sentry', url: 'https://sentry.io/x' }] },
  comments: {
    nodes: [
      { id: 'b', body: 'Only on iPadOS 26', createdAt: '2026-11-10T10:05:00.000Z', user: { name: 'Sam' }, parent: { id: 'a' } },
      { id: 'a', body: 'Repro on iPad Air', createdAt: '2026-11-10T10:00:00.000Z', user: { name: 'Dana' } },
    ],
  },
}

test('Linear: sends the key and turns the issue into markdown, replies under their comment', async () => {
  let auth: string | undefined
  const fetch = async (_url: string, init: RequestInit) => {
    auth = (init.headers as Record<string, string>).Authorization
    return json({ data: { issue } })
  }
  const fetched = await fetchLinearIssue(fetch, 'lin_api_x', 'IOS-12')
  assert.equal(auth, 'lin_api_x')
  assert.deepEqual(linearImages(fetched), ['https://uploads.linear.app/abc/def/shot.png'])
  const md = linearMarkdown(fetched, new Map([['https://uploads.linear.app/abc/def/shot.png', 'k1-IOS-12-image-1.png']]))
  assert.match(md, /^# IOS-12 Paywall crashes on iPad/)
  assert.match(md, /- Priority: High/)
  assert.match(md, /!\[crash\]\(k1-IOS-12-image-1\.png\)/)
  assert.match(md, /- Sentry: https:\/\/sentry\.io\/x/)
  assert.ok(md.indexOf('Repro on iPad Air') < md.indexOf('> Only on iPadOS 26'))
})

test('Linear: a missing issue and a bad key read clearly', async () => {
  const missing = async () => json({ errors: [{ message: 'Entity not found: Issue' }] })
  await assert.rejects(fetchLinearIssue(missing, 'k', 'IOS-1'), /couldn’t find IOS-1/)
  const refused = async () => json({}, 401)
  await assert.rejects(fetchLinearIssue(refused, 'k', 'IOS-1'), (error: Error & { auth?: boolean }) => error.auth === true)
})

test('Slack: resolves mentions, channels, links and entities', () => {
  const names = new Map([['U1', 'Dana']])
  assert.equal(
    slackText('<@U1> see <#C9|ios> and <https://x.dev|the doc> &amp; <!here> &lt;3', names),
    '@Dana see #ios and [the doc](https://x.dev) & @here <3',
  )
})

test('Slack: reads a whole thread with names', async () => {
  const calls: string[] = []
  const fetch = async (url: string) => {
    const method = new URL(url).pathname.split('/').pop()!
    calls.push(method)
    switch (method) {
      case 'conversations.info':
        return json({ ok: true, channel: { id: 'C1', name: 'ios-team' } })
      case 'auth.test':
        return json({ ok: true, team: 'Acme', user: 'alex' })
      case 'conversations.replies':
        return json({
          ok: true,
          messages: [
            { ts: '1731400000.000100', user: 'U1', text: 'Paywall is blank for <@U2>', reply_count: 1 },
            { ts: '1731400100.000100', user: 'U2', text: 'Same here', files: [{ id: 'F1', name: 'shot.png', mimetype: 'image/png', url_private: 'https://files.slack.com/x' }] },
          ],
        })
      case 'users.info':
        return json({ ok: true, user: { name: new URL(url).searchParams.get('user') === 'U1' ? 'dana' : 'sam', profile: { display_name: '' } } })
      default:
        return json({ ok: false, error: 'unknown_method' })
    }
  }
  const thread = await fetchSlackThread(fetch, 'xoxp', 'C1', '1731400000.000100')
  assert.ok(thread.isThread)
  assert.ok(!calls.includes('conversations.history'))
  assert.equal(slackTitle(thread), '#ios-team · dana: Paywall is blank for @sam')
  const md = slackMarkdown(thread, 'https://acme.slack.com/archives/C1/p1731400000000100', new Map([['F1', 'k-shot.png']]))
  assert.match(md, /# Slack thread in #ios-team/)
  assert.match(md, /\*\*sam\*\* · 2024-11-12 08:28 UTC/)
  assert.match(md, /!\[shot\.png\]\(k-shot\.png\)/)
})

test('Slack: a missing channel says why', async () => {
  const fetch = async () => json({ ok: false, error: 'channel_not_found' })
  await assert.rejects(fetchSlackThread(fetch, 'xoxp', 'C1', '1.2'), /another workspace/)
})
