import { Icon, type IconName } from './Icon'

interface EmptyStateProps {
  icon?: IconName
  title: string
  hint?: string
  action?: React.ReactNode
}

export function EmptyState({ icon = 'inbox', title, hint, action }: EmptyStateProps): JSX.Element {
  return (
    <div className="empty">
      <Icon name={icon} />
      <strong>{title}</strong>
      {hint && <div>{hint}</div>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  )
}
