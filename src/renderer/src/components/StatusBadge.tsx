import type { DocStatus } from '@shared/types'

export function StatusBadge({ status }: { status: DocStatus }): JSX.Element {
  return <span className={`badge ${status}`}>{status}</span>
}
