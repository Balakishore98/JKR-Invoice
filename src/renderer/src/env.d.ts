/// <reference types="vite/client" />

import type { JkrApi } from '@shared/api'

declare global {
  interface Window {
    api: JkrApi
  }
}

export {}
