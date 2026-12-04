import { useEffect, useState } from 'react'
import { ArrowUpRight, Play } from '@/ds/icons'
import { Badge, Button, Input, Select, Spinner, type MenuItem } from '@/ds'
import {
  LOCAL_RUNTIMES,
  SUGGESTED_OLLAMA_MODELS,
  localLimits,
  sizeLabel,
  tokensLabel,
  type LocalModel,
  type LocalPull,
  type LocalRuntimeStatus,
} from '@shared/local-models'
import { useLocalModels } from '@/state/localModels'
import { useScop } from '@/state/store'
import { Group, Row } from './SettingsView'
import { LOCAL_MODELS_ANCHOR } from './openLocalModels'
import './LocalModels.css'

/**
 * Settings › Agents › Local models: Ollama, LM Studio and a custom endpoint, each with its state
 * and the button that fixes it (open it, get it), the models each serves with what they can't do,
 * and downloading a model into Ollama without the terminal.
 */
export function LocalModelsGroup() {
  const { status, starting, refresh } = useLocalModels()
  useEffect(() => {
    void refresh()
    // Picks up a runtime the user starts or a model they add elsewhere while Settings is open.
    const timer = window.setInterval(() => void refresh(), 5000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const runtimes = status?.runtimes ?? []
  const ollama = runtimes.find((r) => r.id === 'ollama')
  const custom = runtimes.find((r) => r.id === 'custom')
  return (
    <Group id={LOCAL_MODELS_ANCHOR} title="Local models">
      <Row
        label="On this Mac"
        hint="Run tasks on a model served on this Mac: free and offline, but slower than Claude."
      >
        {/* No "Look again": the group checks every five seconds by itself. */}
        {!status && <Spinner />}
      </Row>
      {runtimes
        .filter((runtime) => runtime.id !== 'custom')
        .map((runtime) => (
          <RuntimeRows key={runtime.id} runtime={runtime} starting={starting === runtime.id} />
        ))}
      {ollama?.state === 'running' && <PullRow pull={status?.pull} installed={ollama.models.map((model) => model.name)} />}
      <CustomRow runtime={custom} />
    </Group>
  )
}

function RuntimeRows({ runtime, starting }: { runtime: LocalRuntimeStatus; starting: boolean }) {
  const start = useLocalModels((s) => s.start)
  const info = LOCAL_RUNTIMES[runtime.id]
  const count = runtime.models.length
  const hint =
    runtime.state === 'running'
      ? `${runtime.version ? `${info.name} ${runtime.version} · ` : ''}${count ? `${count} model${count > 1 ? 's' : ''}` : 'No models yet'} · ${runtime.url.replace(/^https?:\/\//, '')}`
      : starting
        ? `Opening ${info.name}…`
        : runtime.problem
  return (
    <>
      <Row label={info.name} hint={hint}>
        {runtime.state === 'running' && (
          <Badge variant="solid" color="green">
            Running
          </Badge>
        )}
        {runtime.state === 'stopped' &&
          (starting ? (
            <Spinner />
          ) : (
            <Button variant="primary" icon={<Play />} onClick={() => void start(runtime.id)}>
              Open {info.name}
            </Button>
          ))}
        {(runtime.state === 'missing' || runtime.state === 'outdated') && info.downloadUrl && (
          <Button variant="secondary" icon={<ArrowUpRight />} onClick={() => window.open(info.downloadUrl, '_blank')}>
            {runtime.state === 'outdated' ? `Update ${info.name}` : `Get ${info.name}`}
          </Button>
        )}
      </Row>
      {runtime.state === 'running' && count > 0 && (
        <ul className="local-models__list settings__row-extra" aria-label={`${info.name} models`}>
          {runtime.models.map((model) => (
            <ModelLine key={model.id} model={model} />
          ))}
        </ul>
      )}
    </>
  )
}

/** One model: its name, size and context, and plainly what it can't do. */
function ModelLine({ model }: { model: LocalModel }) {
  const limits = localLimits(model)
  const facts = [model.sizeBytes && sizeLabel(model.sizeBytes), model.contextLength && `${tokensLabel(model.contextLength)} context`].filter(Boolean).join(' · ')
  return (
    <li className="local-models__model" title={limits.map((limit) => limit.text).join('\n') || undefined}>
      <span className="local-models__name mono">{model.name}</span>
      {facts && <span className="local-models__facts">{facts}</span>}
      <span className="local-models__badges">
        {model.tools === true && (
          <Badge size="sm" variant="plain">
            Tools
          </Badge>
        )}
        {model.tools === undefined && (
          <Badge size="sm" variant="plain">
            Tools unknown
          </Badge>
        )}
        {limits.map((limit) => (
          <Badge key={limit.short} size="sm" variant="solid" color={limit.tone === 'danger' ? 'red' : 'orange'}>
            {limit.short}
          </Badge>
        ))}
      </span>
    </li>
  )
}

const suggestions: MenuItem<string>[] = SUGGESTED_OLLAMA_MODELS.map((model) => ({ value: model.name, label: `${model.name} · ${model.size}`, description: model.description }))

/** Downloads a model into Ollama: one of the suggested ones, or any name from ollama.com. */
function PullRow({ pull, installed }: { pull?: LocalPull; installed: string[] }) {
  const start = useLocalModels((s) => s.pull)
  const empty = !installed.length
  // Offers the first suggestion Ollama doesn't have yet, and moves on once it does.
  const next = SUGGESTED_OLLAMA_MODELS.find((model) => !installed.includes(model.name))?.name ?? ''
  const [picked, setName] = useState<string>()
  const name = picked ?? next
  const [custom, setCustom] = useState(false)
  useEffect(() => {
    if (picked && installed.includes(picked)) (setName(undefined), setCustom(false))
  }, [installed.join(), picked])
  const busy = !!pull && !pull.done && !pull.error
  const share = pull?.total ? Math.min(1, (pull.completed ?? 0) / pull.total) : undefined
  // Ollama reports "pulling <layer>" while bytes come in, then steps like "verifying sha256 digest".
  const step = busy && !/^pulling /.test(pull.status) ? ` · ${pull.status}` : ''
  const hint = busy
    ? `Downloading ${pull.name}${share !== undefined ? ` · ${Math.round(share * 100)}%` : ''}${step}`
    : pull?.error
      ? `Couldn’t download ${pull.name}: ${pull.error}`
      : empty
        ? 'Ollama has no models yet. Download one that calls tools: agents need them to edit files and run commands.'
        : 'Add another model from ollama.com. Pick one that calls tools.'
  return (
    <>
      <Row label="Download a model" hint={hint}>
        {custom ? (
          <Input data-keeps-text autoFocus className="mono" disabled={busy} value={name} placeholder="qwen3-coder:30b" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void start(name)} />
        ) : (
          <Select
            label="Model to download"
            disabled={busy}
            value={name}
            options={[...suggestions, { value: '', label: 'Another model…' }]}
            onChange={(picked) => (picked ? setName(picked) : (setCustom(true), setName('')))}
          />
        )}
        <Button variant={empty ? 'primary' : 'secondary'} disabled={busy || !name.trim()} onClick={() => void start(name)}>
          Download
        </Button>
      </Row>
      {busy && share !== undefined && (
        <div className="settings__row-extra">
          <div className="local-models__progress" role="progressbar" aria-label={`Downloading ${pull.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
            <span className="local-models__progress-fill" style={{ transform: `scaleX(${share})` }} />
          </div>
        </div>
      )}
    </>
  )
}

/** Any server that speaks Anthropic's Messages API: its URL, and whether it answered. */
function CustomRow({ runtime }: { runtime?: LocalRuntimeStatus }) {
  const settings = useScop((s) => s.settings.localModels)
  const update = useScop((s) => s.updateSettings)
  const refresh = useLocalModels((s) => s.refresh)
  const count = runtime?.models.length ?? 0
  const hint =
    runtime?.state === 'running'
      ? `${count} model${count === 1 ? '' : 's'} at ${runtime.url}`
      : runtime?.state === 'missing'
        ? runtime.problem
        : 'Any server that speaks Anthropic’s Messages API, like llama.cpp’s server, vLLM or LiteLLM. Its models show in the model menu.'
  return (
    <>
      <Row label="Custom endpoint" hint={hint}>
        <Input
          data-keeps-text
          className="mono"
          value={settings?.customUrl ?? ''}
          placeholder="http://localhost:8080"
          onChange={(e) => update({ localModels: { ...settings, customUrl: e.target.value.trim() || undefined } })}
          onBlur={() => void refresh()}
        />
      </Row>
      {runtime?.state === 'running' && count > 0 && (
        <ul className="local-models__list settings__row-extra" aria-label="Custom endpoint models">
          {runtime.models.map((model) => (
            <ModelLine key={model.id} model={model} />
          ))}
        </ul>
      )}
    </>
  )
}
