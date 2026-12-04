/** Build-time values electron-vite inlines from MAIN_VITE_* environment variables. */
interface ImportMetaEnv {
  readonly MAIN_VITE_LICENCE_PUBLIC_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
