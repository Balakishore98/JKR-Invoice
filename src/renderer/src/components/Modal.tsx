import type { ReactNode } from 'react'

interface ModalProps {
  title: string
  wide?: boolean
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}

export function Modal({ title, wide, onClose, children, footer }: ModalProps): JSX.Element {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className={wide ? 'modal wide' : 'modal'}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h3>{title}</h3>
        {children}
        {footer && <div className="modal-actions">{footer}</div>}
      </div>
    </div>
  )
}
