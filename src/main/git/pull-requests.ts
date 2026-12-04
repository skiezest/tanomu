import type { ID } from '@shared/types'
import { mergeMethodFor } from '@shared/approval'
import { githubProblem, type Fix } from '@shared/fixes'
import { AGENT_REPLY_MARK, parsePrUrl, readPullRequest, remotesInclude, type PrCommentRef, type PrEvent, type PrQueryResult, type PrWatchTarget } from '@shared/pull-requests'
import { CommandError, run } from '../exec'
import { agentEnv } from '../agent/shell-env'
import type { AreaHandlers } from '../ipc-contract'

const POLL_MS = 60_000
/** A task in Review with no PR yet is asked about less often. */
const MISSING_EVERY = 5

const PR_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number url title state isDraft reviewDecision headRefName
      reviewThreads(first: 100) {
        nodes { id isResolved path line originalLine
          comments(last: 30) { nodes { id author { login __typename } authorAssociation body createdAt url } } }
      }
      reviews(last: 50) { nodes { id state author { login __typename } authorAssociation body createdAt url } }
      comments(last: 50) { nodes { id author { login __typename } authorAssociation body createdAt url } }
    }
  }
}`

const gh = async (args: string[], cwd?: string) => run('gh', args, { cwd, env: await agentEnv(), timeoutMs: 30_000 })

interface Watched {
  target: PrWatchTarget
  /** The PR's link once found. */
  url?: string
  /** When Scop first saw it, so older conversation comments aren't replayed. */
  since: string
  misses: number
  lastProblem?: string
  /** The linked PR belongs to a repository the task's folder pushes to. */
  ownRepo?: boolean
}

/**
 * Watches the pull requests of tasks out for review. One poll a minute walks the
 * watched tasks one after another (so `gh` is never run in a burst) and pushes
 * each PR's state with the feedback still open on it; the renderer decides what's new.
 */
export function createPullRequestService(emit: (event: PrEvent) => void) {
  const watched = new Map<ID, Watched>()
  let timer: ReturnType<typeof setInterval> | undefined
  let polling: Promise<void> | undefined

  const check = async (entry: Watched) => {
    const { taskId } = entry.target
    try {
      entry.url ??= entry.target.url ?? (await findPr(entry.target))
      if (!entry.url) return
      const pr = parsePrUrl(entry.url)
      if (!pr) return
      // A link found in the thread could point anywhere; only a PR of the task's own repository feeds its agent.
      if (!entry.target.branch && !(entry.ownRepo ??= await isOwnRepo(entry.target.cwd, pr))) {
        throw new Error(`${entry.url} isn’t a pull request of this task’s repository, so Tanomu won’t send its comments to the agent.`)
      }
      const output = await gh(['api', 'graphql', '-f', `query=${PR_QUERY}`, '-f', `owner=${pr.owner}`, '-f', `name=${pr.name}`, '-F', `number=${pr.number}`])
      const result = (JSON.parse(output) as { data?: { repository?: { pullRequest?: PrQueryResult } } }).data?.repository?.pullRequest
      if (!result || watched.get(taskId) !== entry) return
      entry.lastProblem = undefined
      emit({ type: 'update', taskId, ...readPullRequest(result, entry.since) })
    } catch (error) {
      const { message, fix } = describe(error)
      if (message !== entry.lastProblem && watched.get(taskId) === entry) emit({ type: 'problem', taskId, message, ...(fix && { fix }) })
      entry.lastProblem = message
    }
  }

  const poll = (only?: Watched[]) => {
    const run = async () => {
      for (const entry of only ?? [...watched.values()]) {
        if (!entry.url && !entry.target.url && only === undefined && ++entry.misses % MISSING_EVERY !== 1) continue
        await check(entry)
      }
    }
    // One walk at a time; a walk asked for during another runs right after it.
    polling = (polling ?? Promise.resolve()).then(run, run).finally(() => (polling = undefined))
    return polling
  }

  const handlers: AreaHandlers<'pr'> = {
    async watch(targets) {
      const fresh: Watched[] = []
      const next = new Set(targets.map((t) => t.taskId))
      for (const taskId of watched.keys()) if (!next.has(taskId)) watched.delete(taskId)
      for (const target of targets) {
        const known = watched.get(target.taskId)
        const same = known && known.target.cwd === target.cwd && known.target.branch === target.branch && known.target.url === target.url
        if (same) continue
        const entry: Watched = { target, since: known?.since ?? new Date().toISOString(), misses: 0 }
        watched.set(target.taskId, entry)
        fresh.push(entry)
      }
      if (watched.size && !timer) timer = setInterval(() => void poll(), POLL_MS)
      if (!watched.size && timer) {
        clearInterval(timer)
        timer = undefined
      }
      if (fresh.length) void poll(fresh)
    },

    async markReady(cwd, url) {
      await gh(['pr', 'ready', url], cwd || undefined)
      recheck(url)
    },

    async merge(cwd, url) {
      const pr = parsePrUrl(url)
      if (!pr) throw new Error(`${url} isn’t a pull request link.`)
      const view = JSON.parse(await gh(['pr', 'view', url, '--json', 'isDraft'], cwd || undefined)) as { isDraft?: boolean }
      if (view.isDraft) await gh(['pr', 'ready', url], cwd || undefined)
      const allowed = JSON.parse(await gh(['repo', 'view', `${pr.owner}/${pr.name}`, '--json', 'squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed'])) as Parameters<typeof mergeMethodFor>[0]
      // The branch stays: the task's worktree still has it checked out.
      await gh(['pr', 'merge', url, `--${mergeMethodFor(allowed)}`], cwd || undefined)
      recheck(url)
    },
  }

  /** The PR changed because of us: show it now rather than at the next poll. */
  const recheck = (url: string) => {
    const entries = [...watched.values()].filter((entry) => entry.url === url || entry.target.url === url)
    if (entries.length) void poll(entries)
  }

  return {
    handlers,
    shutdown() {
      if (timer) clearInterval(timer)
      watched.clear()
    },
  }
}

async function isOwnRepo(cwd: string, pr: { owner: string; name: string }): Promise<boolean> {
  if (!cwd) return false
  const remotes = await run('git', ['remote', '-v'], { cwd, timeoutMs: 10_000 }).catch(() => '')
  return remotesInclude(remotes, pr.owner, pr.name)
}

/** The PR for the task's branch, open or not. */
async function findPr(target: PrWatchTarget): Promise<string | undefined> {
  if (!target.branch) return undefined
  try {
    const output = await gh(['pr', 'list', '--head', target.branch, '--state', 'all', '--limit', '1', '--json', 'url'], target.cwd)
    return (JSON.parse(output) as { url: string }[])[0]?.url
  } catch (error) {
    if (error instanceof CommandError && /no (pull requests|default remote)/i.test(error.message)) return undefined
    throw error
  }
}

/** Why `gh` failed, with the button that fixes it (install it, sign it in) rather than a command to run. */
function describe(error: unknown): { message: string; fix?: Fix } {
  return githubProblem({ missing: error instanceof CommandError && error.missing, message: error instanceof Error ? error.message : String(error) })
}

/**
 * Answers one PR comment on GitHub as the agent: a reply in its review thread
 * (resolving it when `resolve`), or a PR comment pointing at it.
 */
export async function replyToPrComment(ref: PrCommentRef, text: string, resolve: boolean): Promise<void> {
  const body = `${AGENT_REPLY_MARK}: ${text.trim()}`
  if (ref.source === 'thread' && ref.threadId) {
    const reply = 'mutation($thread: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { id } } }'
    await gh(['api', 'graphql', '-f', `query=${reply}`, '-f', `thread=${ref.threadId}`, '-f', `body=${body}`])
    if (!resolve) return
    const close = 'mutation($thread: ID!) { resolveReviewThread(input: { threadId: $thread }) { thread { isResolved } } }'
    await gh(['api', 'graphql', '-f', `query=${close}`, '-f', `thread=${ref.threadId}`])
    return
  }
  await gh(['pr', 'comment', ref.prUrl, '--body', `${body}\n\n(Re: ${ref.url})`])
}
