import type { ID, ISODate, ThreadEntry } from '@shared/types'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** A thread entry before it gets its id and timestamp. */
export type NewThreadEntry = DistributiveOmit<ThreadEntry, 'id' | 'createdAt'>

export function createEntry(fields: NewThreadEntry, id: ID, createdAt: ISODate): ThreadEntry {
  return { ...fields, id, createdAt } as ThreadEntry
}
