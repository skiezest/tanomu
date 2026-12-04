import { readFile, rename, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

/**
 * A JSON document on disk. Writes are atomic (temp file + rename, so a crash never
 * leaves half a file) and serialized: saves that arrive while one is in flight
 * coalesce into a single write of the newest value.
 */
export class JsonFile<T> {
  private latest: T | undefined
  private scheduled: Promise<void> | null = null
  private queue: Promise<void> = Promise.resolve()

  constructor(readonly path: string) {}

  async read(): Promise<T | null> {
    try {
      return JSON.parse(await readFile(this.path, 'utf8')) as T
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  write(value: T): Promise<void> {
    this.latest = value
    if (!this.scheduled) {
      this.scheduled = this.queue.then(() => {
        this.scheduled = null
        return this.writeAtomically(JSON.stringify(this.latest))
      })
      this.queue = this.scheduled.catch(() => undefined)
    }
    return this.scheduled
  }

  private async writeAtomically(json: string): Promise<void> {
    const temp = `${this.path}.tmp`
    await mkdir(dirname(this.path), { recursive: true })
    await writeFile(temp, json, 'utf8')
    await rename(temp, this.path)
  }
}
