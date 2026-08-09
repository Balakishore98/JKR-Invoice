import { useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from './Icon'

export interface RowAction {
  label: string
  icon?: IconName
  onSelect: () => void
  danger?: boolean
  /** Draws a divider above this entry — use to fence destructive actions off. */
  separated?: boolean
  hidden?: boolean
}

interface RowMenuProps {
  actions: RowAction[]
  disabled?: boolean
}

/**
 * Overflow menu for table row actions.
 *
 * Five buttons per row wrapped onto two lines and turned a 40-row table into a
 * wall of chrome. One trigger per row keeps the eye on the data, and the menu
 * has room for full words instead of abbreviations.
 */
export function RowMenu({ actions, disabled }: RowMenuProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const [dropUp, setDropUp] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const visible = actions.filter((action) => !action.hidden)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent): void => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = (): void => {
    // Flip the menu above the trigger near the bottom of the window, otherwise
    // the last rows of a long table open a menu that is cut off.
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect) setDropUp(window.innerHeight - rect.bottom < 220)
    setOpen((current) => !current)
  }

  return (
    <div className="menu-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        className="icon"
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Actions"
        title="Actions"
      >
        <Icon name="more" />
      </button>

      {open && (
        <div className={dropUp ? 'menu up' : 'menu'} role="menu">
          {visible.map((action, index) => (
            <div key={action.label}>
              {action.separated && index > 0 && <div className="menu-sep" />}
              <button
                role="menuitem"
                className={action.danger ? 'danger' : ''}
                onClick={() => {
                  setOpen(false)
                  action.onSelect()
                }}
              >
                {action.icon && <Icon name={action.icon} />}
                {action.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
