import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONNECTORS, EMPTY_CONNECTORS, availableConnectors, catalogFor, catalogServer, connectedEntries, connectorHealth, entrySummary, claudeAiMatch, claudeAiRunSettings, claudeAiToolServer, codexServerArgs, connectorId, connectorSpec, customServer, parseClaudeAiList, projectsLine, signInUrl, splitCommand, toggleProject, usedIn } from './connectors'

test('catalog: ids are unique server names both CLIs accept', () => {
  const ids = CONNECTORS.map((spec) => spec.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/)
  assert.ok(!ids.includes('scop'))
})

test('catalog: a token becomes a bearer header, trimmed, and a missing one is asked for', () => {
  const github = connectorSpec('github')!
  assert.deepEqual(catalogServer(github, { token: ' github_pat_x ' }), {
    ok: true,
    values: { token: 'github_pat_x' },
    server: { type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer github_pat_x' } },
  })
  assert.deepEqual(catalogServer(github, {}), { ok: false, problem: 'Add the personal access token first.' })
})

test('catalog: services with a sign-in ask for nothing to paste', () => {
  for (const id of ['linear', 'notion', 'sentry', 'amplitude', 'atlassian', 'vercel']) {
    const spec = connectorSpec(id)!
    assert.ok(spec.signIn, id)
    assert.deepEqual(spec.fields, [], id)
    assert.match(signInUrl(spec)!, /^https:\/\//)
  }
  assert.equal(signInUrl(connectorSpec('github')!), undefined)
})

test('catalog: Amplitude signs in to the region picked, US unless told', () => {
  const amplitude = connectorSpec('amplitude')!
  assert.equal(signInUrl(amplitude), 'https://mcp.amplitude.com/mcp')
  assert.equal(signInUrl(amplitude, 'eu'), 'https://mcp.eu.amplitude.com/mcp')
  assert.equal(signInUrl(amplitude, 'mars'), 'https://mcp.amplitude.com/mcp')
})

test('catalog: Slack only comes through claude.ai', () => {
  const slack = connectorSpec('slack')!
  assert.equal(slack.claudeAi, 'Slack')
  assert.equal(slack.signIn, undefined)
})

test('catalog: optional fields may be empty, and servers without fields need nothing', () => {
  const context7 = catalogServer(connectorSpec('context7')!, {})
  assert.ok(context7.ok && 'url' in context7.server && Object.keys(context7.server.headers).length === 0)
  const xcode = catalogServer(connectorSpec('xcode')!, {})
  assert.deepEqual(xcode.ok && xcode.server, { command: 'xcrun', args: ['mcpbridge'], env: {} })
})

test('catalog: App Store Connect passes its key as environment', () => {
  const built = catalogServer(connectorSpec('app-store-connect')!, { keyId: 'K', issuerId: 'I', p8Path: '/keys/a.p8' })
  assert.ok(built.ok && 'command' in built.server)
  assert.deepEqual(built.server.env, { APP_STORE_CONNECT_KEY_ID: 'K', APP_STORE_CONNECT_ISSUER_ID: 'I', APP_STORE_CONNECT_P8_PATH: '/keys/a.p8' })
})

test('catalog: servers that build or drive apps stay out of the Delegate', () => {
  for (const id of ['xcode', 'xcodebuild', 'blender']) assert.equal(connectorSpec(id)!.delegate, false)
  assert.equal(connectorSpec('linear')!.delegate, true)
})

test('splitCommand: words, quotes and escapes, with nothing expanded', () => {
  assert.deepEqual(splitCommand('npx -y some-mcp --flag'), ['npx', '-y', 'some-mcp', '--flag'])
  assert.deepEqual(splitCommand(`node "/Users/me/My Tools/server.js" --name 'a b' ""`), ['node', '/Users/me/My Tools/server.js', '--name', 'a b', ''])
  assert.deepEqual(splitCommand('run a\\ b $HOME'), ['run', 'a b', '$HOME'])
  assert.deepEqual(splitCommand('   '), [])
})

test('custom: a command with its environment', () => {
  const built = customServer({ name: 'Jira Cloud', target: 'npx -y jira-mcp', secrets: 'JIRA_TOKEN=abc=def\n\nJIRA_HOST = acme.atlassian.net', delegate: true })
  assert.deepEqual(built, {
    ok: true,
    connector: { id: 'jira-cloud', name: 'Jira Cloud', target: 'npx -y jira-mcp', delegate: true },
    server: { command: 'npx', args: ['-y', 'jira-mcp'], env: { JIRA_TOKEN: 'abc=def', JIRA_HOST: 'acme.atlassian.net' } },
  })
})

test('custom: a URL with headers, showing only its host', () => {
  const built = customServer({ name: 'Railway', target: 'https://mcp.railway.com/team?key=secret', secrets: 'Authorization: Bearer t:1', delegate: false })
  assert.ok(built.ok)
  assert.equal(built.connector.target, 'mcp.railway.com')
  assert.deepEqual(built.server, { type: 'http', url: 'https://mcp.railway.com/team?key=secret', headers: { Authorization: 'Bearer t:1' } })
})

test('custom: says what is wrong', () => {
  const input = { name: 'X', target: 'run', secrets: '', delegate: false }
  assert.deepEqual(customServer({ ...input, name: ' ! ' }), { ok: false, problem: 'Give the server a name.' })
  assert.deepEqual(customServer({ ...input, name: 'Linear' }), { ok: false, problem: 'There’s already a connector called Linear.' })
  assert.deepEqual(customServer({ ...input, name: 'Tanomu' }), { ok: false, problem: 'There’s already a connector called Tanomu.' })
  assert.deepEqual(customServer({ ...input, name: 'Scop' }), { ok: false, problem: 'There’s already a connector called Scop.' })
  assert.deepEqual(customServer(input, ['x']), { ok: false, problem: 'There’s already a connector called X.' })
  assert.deepEqual(customServer({ ...input, target: ' ' }), { ok: false, problem: 'Add the command that starts the server, or its URL.' })
  assert.deepEqual(customServer({ ...input, secrets: 'no separator' }), { ok: false, problem: '"no separator" isn’t KEY=value.' })
  assert.deepEqual(customServer({ ...input, target: 'https://x.dev/mcp', secrets: 'TOKEN=1' }), { ok: false, problem: '"TOKEN=1" isn’t Header: value.' })
})

test('connectorId: a plain slug', () => {
  assert.equal(connectorId('  My Façade / Tools! '), 'my-facade-tools')
})

test('codexServerArgs: commands and URLs as -c overrides', () => {
  assert.deepEqual(
    codexServerArgs({
      sentry: { command: 'npx', args: ['-y', '@sentry/mcp-server@latest'], env: { SENTRY_ACCESS_TOKEN: 't' } },
      xcode: { command: 'xcrun', args: ['mcpbridge'], env: {} },
      linear: { type: 'http', url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer k' } },
      figma: { type: 'http', url: 'http://127.0.0.1:3845/mcp', headers: {} },
    }),
    [
      '-c', 'mcp_servers.sentry.command="npx"',
      '-c', 'mcp_servers.sentry.args=["-y","@sentry/mcp-server@latest"]',
      '-c', 'mcp_servers.sentry.env={ "SENTRY_ACCESS_TOKEN" = "t" }',
      '-c', 'mcp_servers.xcode.command="xcrun"',
      '-c', 'mcp_servers.xcode.args=["mcpbridge"]',
      '-c', 'mcp_servers.linear.url="https://mcp.linear.app/mcp"',
      '-c', 'mcp_servers.linear.http_headers={ "Authorization" = "Bearer k" }',
      '-c', 'mcp_servers.figma.url="http://127.0.0.1:3845/mcp"',
    ],
  )
})

test('projects: a connector loads only where it is used', () => {
  assert.equal(usedIn('all', 'p1'), true)
  assert.equal(usedIn(['p1'], 'p1'), true)
  assert.equal(usedIn(['p1'], 'p2'), false)
  assert.equal(usedIn([], 'p1'), false)
  assert.equal(usedIn(undefined, 'p1'), false)
  assert.equal(usedIn(['p1'], undefined), false)
  assert.equal(usedIn('all', undefined), true)
})

test('projects: the picker line', () => {
  const names = { a: 'Tanomu', b: 'Opal', c: 'Site' }
  assert.equal(projectsLine('all', names), 'All projects')
  assert.equal(projectsLine([], names), 'No projects')
  assert.equal(projectsLine(['gone'], names), 'No projects')
  assert.equal(projectsLine(['a'], names), 'Tanomu')
  assert.equal(projectsLine(['a', 'b'], names), 'Tanomu and Opal')
  assert.equal(projectsLine(['a', 'b', 'c'], names), '3 projects')
})

test('projects: toggling in the menu', () => {
  const all = ['a', 'b', 'c']
  assert.equal(toggleProject([], 'all', all), 'all')
  assert.deepEqual(toggleProject('all', 'all', all), [])
  assert.deepEqual(toggleProject('all', 'b', all), ['a', 'c'])
  assert.deepEqual(toggleProject(['a'], 'b', all), ['a', 'b'])
  assert.deepEqual(toggleProject(['a', 'b'], 'b', all), ['a'])
  assert.equal(toggleProject(['a', 'b'], 'c', all), 'all')
  // A project that's gone drops out; with one project, picking it stays a pick, not "all".
  assert.deepEqual(toggleProject(['gone'], 'a', all), ['a'])
  assert.deepEqual(toggleProject([], 'a', ['a']), ['a'])
})

test('claude.ai: a run with none to use keeps them all off, as SCP-46 had it', () => {
  assert.deepEqual(claudeAiRunSettings(undefined), { disableClaudeAiConnectors: true })
  assert.deepEqual(claudeAiRunSettings({ use: [], all: ['Slack', 'Notion'] }), { disableClaudeAiConnectors: true })
})

test('claude.ai: a run loads the ones it uses and denies the rest by name', () => {
  assert.deepEqual(claudeAiRunSettings({ use: ['Slack', 'Notion'], all: ['Slack', 'Notion', 'Figma', 'Claude Docs'] }), {
    deniedMcpServers: [{ serverName: 'claude.ai Figma' }, { serverName: 'claude.ai Claude Docs' }],
  })
  assert.deepEqual(claudeAiRunSettings({ use: ['Slack'], all: ['Slack'] }), {})
})

test('claude.ai: tool server names as Claude Code writes them', () => {
  assert.equal(claudeAiToolServer('Slack'), 'claude_ai_Slack')
  assert.equal(claudeAiToolServer('Claude Docs'), 'claude_ai_Claude_Docs')
})

test('claude.ai: reading claude mcp list', () => {
  const output = [
    'Checking MCP server health…',
    '',
    'claude.ai Claude Docs: https://api.anthropic.com/v1/pages/mcp - ✔ Connected',
    'claude.ai Slack: https://mcp.slack.com/mcp - ✔ Connected',
    'claude.ai Amplitude: https://mcp.eu.amplitude.com/mcp - ! Needs authentication',
    'claude.ai Asana: https://mcp.asana.com/sse - ✗ Failed to connect',
    'plugin:vercel:vercel: https://mcp.vercel.com (HTTP) - ! Needs authentication',
    'linear: https://mcp.linear.app/mcp (HTTP) - ✔ Connected',
  ].join('\n')
  assert.deepEqual(parseClaudeAiList(output), [
    { name: 'Claude Docs', url: 'https://api.anthropic.com/v1/pages/mcp', health: 'connected' },
    { name: 'Slack', url: 'https://mcp.slack.com/mcp', health: 'connected' },
    { name: 'Amplitude', url: 'https://mcp.eu.amplitude.com/mcp', health: 'needs-auth' },
    { name: 'Asana', url: 'https://mcp.asana.com/sse', health: 'failed' },
  ])
  assert.deepEqual(parseClaudeAiList(''), [])
})

test('claude.ai: the catalog entry for the same service, by host or name', () => {
  const account = [
    { name: 'Linear', url: 'https://mcp.linear.app/mcp' },
    { name: 'Amplitude', url: 'https://mcp.eu.amplitude.com/mcp' },
    { name: 'Slack', url: 'https://mcp.slack.com/mcp' },
  ]
  assert.equal(claudeAiMatch(connectorSpec('linear')!, account), 'Linear')
  assert.equal(claudeAiMatch(connectorSpec('amplitude')!, account), 'Amplitude')
  assert.equal(claudeAiMatch(connectorSpec('slack')!, account), 'Slack')
  assert.equal(claudeAiMatch(connectorSpec('notion')!, account), undefined)
})

test('connected: health reads the start problem', () => {
  assert.equal(connectorHealth({}), 'ok')
  assert.equal(connectorHealth({ problem: 'Linear turned the sign-in down. Sign in again.' }), 'signed-out')
  assert.equal(connectorHealth({ problem: 'Figma’s desktop app isn’t running.' }), 'failed')
})

test('connected: every kind in one list, by name, sign-ins here before claude.ai’s', () => {
  const entries = connectedEntries({
    states: {
      linear: { on: true, tools: 23, projects: 'all' },
      figma: { on: true, problem: 'Figma isn’t open.', projects: ['a'] },
      github: { on: false, projects: 'all' },
      jira: { on: true, projects: [] },
    },
    custom: [{ id: 'jira', name: 'jira', target: 'npx -y jira-mcp', delegate: false }],
    claudeAi: {
      connectors: [
        { name: 'Linear', url: 'https://mcp.linear.app/mcp', health: 'connected', projects: [] },
        { name: 'Asana', url: 'https://mcp.asana.com/sse', health: 'needs-auth', projects: 'all' },
      ],
    },
  })
  assert.deepEqual(
    entries.map((entry) => [entry.key, entry.kind, entry.health]),
    [
      ['claude.ai Asana', 'claude-ai', 'signed-out'],
      ['figma', 'catalog', 'failed'],
      ['jira', 'custom', 'ok'],
      ['linear', 'catalog', 'ok'],
      ['claude.ai Linear', 'claude-ai', 'ok'],
    ],
  )
  assert.equal(entries.find((entry) => entry.key === 'linear')?.tools, 23)
  assert.deepEqual(connectedEntries(EMPTY_CONNECTORS), [])
})

test('available: what’s off, without the claude.ai-only ones the account has', () => {
  const ids = (status: typeof EMPTY_CONNECTORS) => availableConnectors(status).map((spec) => spec.id)
  assert.ok(ids(EMPTY_CONNECTORS).includes('slack'))
  const withSlack = { ...EMPTY_CONNECTORS, states: { github: { on: true, projects: 'all' as const } }, claudeAi: { connectors: [{ name: 'Slack', url: 'https://mcp.slack.com/mcp', health: 'connected' as const, projects: [] }] } }
  assert.ok(!ids(withSlack).includes('slack'))
  assert.ok(!ids(withSlack).includes('github'))
  // Linear through claude.ai still leaves Tanomu's own Linear sign-in, for Codex.
  assert.ok(ids({ ...withSlack, claudeAi: { connectors: [{ name: 'Linear', url: 'https://mcp.linear.app/mcp', health: 'connected', projects: [] }] } }).includes('linear'))
})

test('claude.ai: what a connector does comes from the catalog when Tanomu knows it', () => {
  assert.equal(catalogFor({ name: 'Slack', url: 'https://mcp.slack.com/mcp' })?.id, 'slack')
  assert.equal(catalogFor({ name: 'Amplitude EU', url: 'https://mcp.eu.amplitude.com/mcp' })?.id, 'amplitude')
  assert.equal(catalogFor({ name: 'Canva', url: 'https://mcp.canva.com/mcp' }), undefined)
})

test('connected: what each one does', () => {
  const status = {
    states: { figma: { on: true, projects: 'all' as const }, mine: { on: true, projects: [] } },
    custom: [{ id: 'mine', name: 'Mine', target: 'mcp.example.com', delegate: true }],
    claudeAi: { connectors: [{ name: 'Slack', url: 'https://mcp.slack.com/mcp', health: 'connected' as const, projects: [] }, { name: 'Canva', url: 'https://mcp.canva.com/mcp', health: 'connected' as const, projects: [] }] },
  }
  const summaries = Object.fromEntries(connectedEntries(status).map((entry) => [entry.key, entrySummary(entry, status)]))
  assert.match(summaries.figma, /^Reads the frame/)
  assert.match(summaries['claude.ai Slack'], /^Read channels/)
  assert.equal(summaries['claude.ai Canva'], 'Signed in on claude.ai, for Claude Code tasks and the Delegate.')
  assert.equal(summaries.mine, 'mcp.example.com · tasks and the Delegate')
})
