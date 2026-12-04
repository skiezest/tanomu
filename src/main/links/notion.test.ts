import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchNotionPage, notionImages, notionMarkdown, notionToMarkdown, readNotionPage, type NotionClient } from './notion'

const URL = 'https://www.notion.so/acme/Launch-plan-1a2b3c4d5e6f40718293a4b5c6d7e8f9'
const IMAGE = 'https://prod-files-secure.s3.us-west-2.amazonaws.com/x/shot.png?X-Amz-Signature=abc'

const PAGE_TEXT = `Here is the result of "view" for the Page with URL ${URL} as of 2026-11-20T10:00:00.000Z:
<page url="${URL}">
<ancestor-path>
<parent-page url="https://www.notion.so/a" title="Product"/>
<parent-page url="https://www.notion.so/b" title="Roadmap &amp; plans"/>
</ancestor-path>
<properties>
{"title":"Launch plan","Status":"In progress","Owners":["Dana","Sam"],"Due":{"start":"2026-12-01"},"Empty":""}
</properties>
<content>
## Goals {color="blue"}
Ship the paywall to <mention url="user://123">Dana</mention>'s team, see <mention-page url="https://www.notion.so/c">Pricing</mention-page>.
<callout icon="💡" color="yellow_bg">
	Remember the **iPad** layout.
	Second line.
</callout>
<p />

<image source="${IMAGE}">The paywall</image>
<columns>
	<column>
		Left side
	</column>
	<column>
		Right side
	</column>
</columns>
<table header-row="true">
	<tr>
		<td>Part</td>
		<td>Owner</td>
	</tr>
	<tr>
		<td color="red">Paywall | iPad</td>
		<td>Dana</td>
	</tr>
</table>
<details color="gray">
<summary>More</summary>
	Hidden detail <span color="red">in red</span>
</details>
<page url="https://www.notion.so/d">QA checklist</page>
<database url="https://www.notion.so/e" inline="true">Bugs</database>
<file source="notion-file-block://f" url="https://files.notion.so/spec.pdf">Spec</file>
<page-discussions count="1"/>
</content>
</page>`

const answer = JSON.stringify({ metadata: { type: 'page' }, title: 'Launch plan', url: URL, text: PAGE_TEXT })

test('Notion: reads the title, where the page sits and its properties', () => {
  const page = readNotionPage(answer, URL)
  assert.equal(page.title, 'Launch plan')
  assert.equal(page.url, URL)
  assert.deepEqual(page.path, ['Product', 'Roadmap & plans'])
  assert.deepEqual(page.properties, [
    ['Status', 'In progress'],
    ['Owners', 'Dana, Sam'],
    ['Due', '2026-12-01'],
  ])
})

test('Notion: turns Notion-flavoured markdown into plain markdown', () => {
  const { body } = readNotionPage(answer, URL)
  assert.match(body, /^## Goals$/m)
  assert.match(body, /Ship the paywall to @Dana's team, see \[Pricing\]\(https:\/\/www\.notion\.so\/c\)\./)
  assert.match(body, /^> 💡 Remember the \*\*iPad\*\* layout\.\n> Second line\.$/m)
  assert.ok(body.includes(`![The paywall](${IMAGE})`))
  assert.match(body, /Left side/)
  assert.doesNotMatch(body, /<\/?columns?|<p \/>|<span|color=/)
  assert.match(body, /^\| Part \| Owner \|\n\| --- \| --- \|\n\| Paywall \\\| iPad \| Dana \|$/m)
  assert.match(body, /<details>\n<summary>More<\/summary>/)
  assert.match(body, /\[QA checklist\]\(https:\/\/www\.notion\.so\/d\)/)
  assert.match(body, /\[Bugs\]\(https:\/\/www\.notion\.so\/e\) \(database\)/)
  assert.match(body, /\[Spec\]\(https:\/\/files\.notion\.so\/spec\.pdf\)/)
  assert.doesNotMatch(body, /\n{3,}/)
})

test('Notion: writes one document, with the saved image in place of the signed link', () => {
  const page = readNotionPage(answer, URL)
  assert.deepEqual(notionImages(page), [IMAGE])
  const md = notionMarkdown(page, new Map([[IMAGE, 'k1-Launch plan-image-1.png']]))
  assert.match(md, /^# Launch plan\n\nNotion page: https:\/\/www\.notion\.so\/acme\/Launch-plan-/)
  assert.match(md, /- In: Product › Roadmap & plans\n- Status: In progress/)
  assert.match(md, /!\[The paywall\]\(k1-Launch plan-image-1\.png\)/)
  assert.ok(!md.includes('X-Amz-Signature'))
})

test('Notion: a plain-text answer without a wrapper still reads', () => {
  const page = readNotionPage('<page url="x">\n<content>\n# Notes\nHello <empty-block/>\n</content>\n</page>', URL)
  assert.equal(page.title, 'Notes')
  assert.equal(notionToMarkdown('<image source="https://a/b.png"/>\n\n\n\n<mention-date start="2026-01-02"/>'), '![](https://a/b.png)\n\n2026-01-02')
})

const client = (result: { content?: unknown; isError?: boolean }, params = ['id', 'include_file_urls']) => {
  const calls: Record<string, unknown>[] = []
  const stub: NotionClient = {
    fetchParams: async () => params,
    callTool: async (name, args) => {
      assert.equal(name, 'notion-fetch')
      calls.push(args)
      return result
    },
  }
  return { stub, calls }
}

test('Notion: fetches the page by its link, asking for image links only where the tool takes it', async () => {
  const { stub, calls } = client({ content: [{ type: 'text', text: answer }] })
  const page = await fetchNotionPage(stub, URL)
  assert.equal(page.title, 'Launch plan')
  assert.deepEqual(calls, [{ id: URL, include_file_urls: true }])

  const older = client({ content: [{ type: 'text', text: answer }] }, ['id'])
  await fetchNotionPage(older.stub, URL)
  assert.deepEqual(older.calls, [{ id: URL }])
})

test('Notion: a page the sign-in can’t see is an access problem, other errors say what Notion said', async () => {
  const hidden = client({ isError: true, content: [{ type: 'text', text: 'object_not_found: Could not find page with ID 1a2b' }] })
  await assert.rejects(fetchNotionPage(hidden.stub, URL), (error: Error & { kind?: string }) => error.kind === 'access' && /another workspace/.test(error.message))
  const broken = client({ isError: true, content: [{ type: 'text', text: 'rate_limited: Slow down' }] })
  await assert.rejects(fetchNotionPage(broken.stub, URL), (error: Error & { kind?: string }) => error.kind === undefined && /rate_limited/.test(error.message))
})
