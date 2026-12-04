import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findLocalModel, probeCustom, probeLmStudio, probeOllama, readLmStudioModels, readOllamaShow } from './local-models'

/** A fetch that answers from a table of paths, and refuses anything else like a closed port. */
function fakeFetch(routes: Record<string, unknown>): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    let key = url.pathname
    if (key === '/api/show') key += `:${(JSON.parse(String(init?.body)) as { model: string }).model}`
    if (!(key in routes)) throw new TypeError('fetch failed')
    const body = routes[key]
    if (typeof body === 'number') return new Response('', { status: body })
    return new Response(JSON.stringify(body), { status: 200 })
  }) as typeof fetch
}

const ollamaRoutes = {
  '/api/version': { version: '0.15.2' },
  '/api/tags': { models: [{ name: 'qwen3-coder:30b', size: 18_600_000_000 }, { name: 'nomic-embed-text:latest', size: 270_000_000 }, { name: 'gemma3:4b', size: 3_300_000_000 }] },
  '/api/show:qwen3-coder:30b': { capabilities: ['completion', 'tools'], model_info: { 'general.architecture': 'qwen3moe', 'qwen3moe.context_length': 262144 } },
  '/api/show:nomic-embed-text:latest': { capabilities: ['embedding'], model_info: { 'nomic-bert.context_length': 2048 } },
  '/api/show:gemma3:4b': { capabilities: ['completion', 'vision'], model_info: { 'gemma3.context_length': 131072 } },
}

test("reads what Ollama says a model can do from its capabilities and metadata", () => {
  assert.deepEqual(readOllamaShow(ollamaRoutes['/api/show:qwen3-coder:30b']), { contextLength: 262144, tools: true, vision: false, chat: true })
  assert.equal(readOllamaShow({ capabilities: ['embedding'] }).chat, false)
  // An older Ollama without capabilities: unknown, not "no".
  assert.deepEqual(readOllamaShow({}), { contextLength: undefined, tools: undefined, vision: undefined, chat: true })
})

test('a running Ollama lists its chat models with their tools and context, leaving out embedding models', async () => {
  const status = await probeOllama('http://localhost:11434', fakeFetch(ollamaRoutes))
  assert.equal(status.state, 'running')
  assert.equal(status.version, '0.15.2')
  assert.deepEqual(
    status.models.map((m) => [m.id, m.tools, m.contextLength]),
    [
      ['local:ollama/qwen3-coder:30b', true, 262144],
      ['local:ollama/gemma3:4b', false, 131072],
    ],
  )
})

test('an Ollama too old for the Anthropic API says so instead of listing models that would fail', async () => {
  const status = await probeOllama('http://localhost:11434', fakeFetch({ ...ollamaRoutes, '/api/version': { version: '0.12.6' } }))
  assert.equal(status.state, 'outdated')
  assert.match(status.problem ?? '', /Update it to 0\.14\.0/)
  assert.deepEqual(status.models, [])
})

test('an Ollama that is not answering is stopped or missing, never running', async () => {
  const status = await probeOllama('http://localhost:11434', fakeFetch({}))
  assert.ok(status.state === 'stopped' || status.state === 'missing')
  assert.ok(status.problem)
})

test("LM Studio's model list keeps language models with their context and tool use", () => {
  const models = readLmStudioModels({
    data: [
      { id: 'qwen/qwen3-coder-30b', type: 'llm', max_context_length: 262144, loaded_context_length: 32768, capabilities: ['tool_use'] },
      { id: 'text-embedding-nomic', type: 'embeddings', max_context_length: 2048 },
      { id: 'google/gemma-3-12b', type: 'vlm', max_context_length: 131072 },
    ],
  })
  assert.deepEqual(
    models.map((m) => [m.id, m.contextLength, m.tools, m.vision]),
    [
      ['local:lmstudio/qwen/qwen3-coder-30b', 32768, true, false],
      ['local:lmstudio/google/gemma-3-12b', 131072, undefined, true],
    ],
  )
})

test('LM Studio without its v0 API still lists models from /v1/models', async () => {
  const status = await probeLmStudio('http://localhost:1234', fakeFetch({ '/v1/models': { data: [{ id: 'mistral-small' }, { id: 'text-embedding-3' }] } }))
  assert.equal(status.state, 'running')
  assert.deepEqual(status.models.map((m) => m.name), ['mistral-small'])
})

test('a custom endpoint lists what /v1/models returns, and is unset without a URL', async () => {
  assert.equal((await probeCustom('', fakeFetch({}))).state, 'unset')
  const status = await probeCustom('http://localhost:8080', fakeFetch({ '/v1/models': { data: [{ id: 'devstral' }] } }))
  assert.deepEqual(status.models.map((m) => m.id), ['local:custom/devstral'])
  assert.equal((await probeCustom('http://localhost:8080', fakeFetch({}))).state, 'missing')
})

test('a run finds its model, or learns plainly why it cannot', async () => {
  const found = await findLocalModel('local:ollama/qwen3-coder:30b', undefined, fakeFetch(ollamaRoutes))
  assert.ok('model' in found && found.model.contextLength === 262144 && found.url === 'http://localhost:11434')
  const gone = await findLocalModel('local:ollama/llama3.3:70b', undefined, fakeFetch(ollamaRoutes))
  assert.ok('problem' in gone && /doesn’t have llama3\.3:70b/.test(gone.problem))
  const down = await findLocalModel('local:ollama/qwen3-coder:30b', undefined, fakeFetch({}))
  assert.ok('problem' in down)
  // A custom endpoint may serve models it doesn't list.
  const unlisted = await findLocalModel('local:custom/anything', { customUrl: 'http://localhost:8080' }, fakeFetch({ '/v1/models': { data: [] } }))
  assert.ok('model' in unlisted && unlisted.model.name === 'anything')
})
