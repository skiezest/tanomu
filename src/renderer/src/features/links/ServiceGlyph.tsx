import type { LinkService } from '@shared/links'

/** Small monochrome marks for the services links come from. Drawn on a 16px grid in currentColor. */
export function ServiceGlyph({ service, size = 14 }: { service: LinkService; size?: number }) {
  if (service === 'linear') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
        <path d="M1.2 9.5 6.5 14.8A7 7 0 0 1 1.2 9.5Z" />
        <path d="M1 7.6 8.4 15a7 7 0 0 0 1.6-.3L1.3 6a7 7 0 0 0-.3 1.6Z" />
        <path d="M1.9 4.6 11.4 14.1c.4-.2.8-.5 1.1-.8L2.7 3.5c-.3.3-.6.7-.8 1.1Z" />
        <path d="M3.8 2.6A7 7 0 1 1 13.4 12.2Z" />
      </svg>
    )
  }
  if (service === 'notion') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="2.25" y="1.75" width="11.5" height="12.5" rx="2.25" strokeWidth="1.3" />
        <path d="M5.75 11V5l4.5 6V5" strokeWidth="1.4" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden>
      <path d="M6 2.5v11M10 2.5v11M2.5 6h11M2.5 10h11" />
    </svg>
  )
}
