/**
 * Which send is each project's latest. Starting a turn takes a few awaits (folders,
 * the relay, the shell), so a send claims its project before the first one and checks
 * just before it starts a process: a newer send, or a stop, in between makes the check
 * fail, and only one process runs per project. Pure.
 */
export class LatestStarts<Key> {
  private readonly latest = new Map<Key, number>()
  private count = 0

  /** Claims the key. The check it returns stays true until the next claim or cancel of that key. */
  claim(key: Key): () => boolean {
    const start = ++this.count
    this.latest.set(key, start)
    return () => this.latest.get(key) === start
  }

  /** Cancels the key's start in progress, if any. */
  cancel(key: Key): void {
    this.latest.delete(key)
  }

  cancelAll(): void {
    this.latest.clear()
  }
}
