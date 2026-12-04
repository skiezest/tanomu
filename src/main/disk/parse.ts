import { isAbsolute, relative, sep } from 'node:path'

/** Pure helpers for the disk clean-up's scan, tested in parse.test.ts. */

/**
 * Every process's working folder, from `lsof -a -d cwd -Fn`: field lines, "p<pid>" then "fcwd"
 * then "n<path>". Anything else (other fields, warnings) is skipped.
 */
export function parseLsofCwds(output: string): string[] {
  const paths = new Set<string>()
  for (const line of output.split('\n')) if (line.startsWith('n/')) paths.add(line.slice(1).trimEnd())
  return [...paths]
}

/** Whether `path` is `folder` or inside it. */
export function isInside(path: string, folder: string): boolean {
  const rel = relative(folder, path)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}

/** Whether any of `paths` is inside `folder`: a process working there. */
export const anyInside = (paths: readonly string[], folder: string): boolean => paths.some((path) => isInside(path, folder))

/** `du -sk <path>` prints "<kilobytes>\t<path>"; bytes, or 0 when it can't be read. */
export function parseDuBytes(output: string): number {
  const kb = Number.parseInt(output.trim().split(/\s+/)[0] ?? '', 10)
  return Number.isFinite(kb) && kb > 0 ? kb * 1024 : 0
}

/** Runs `work` over `items`, at most `limit` at a time, keeping their order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await work(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
