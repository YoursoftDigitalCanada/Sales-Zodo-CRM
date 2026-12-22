// Ported from the Planora template (components/ui.jsx). Keep in step with the template; app data comes in through props.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { tplPortalRoot } from './portal'
import { clamp, cx, initials } from './format'
import { uiZoom } from './hooks'

/* ============================================================
   CountUp — writes straight into the DOM on every frame so a
   counting number never re-renders its parent. Re-targets
   smoothly when `value` changes.
   ============================================================ */
const intFmt = (n) => Math.round(n).toLocaleString('en-US')

export function CountUp({ value, format = intFmt, duration = 1400, delay = 0, className }: any) {
  const ref = useRef(null)
  const shown = useRef(null)
  const fmt = useRef(format)
  useLayoutEffect(() => {
    fmt.current = format
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const from = shown.current ?? 0
    const to = value
    const reduced = document.documentElement.dataset.motion === 'reduced'
    if (reduced || from === to) {
      shown.current = to
      el.textContent = fmt.current(to)
      return undefined
    }
    let raf = 0
    let start = 0
    const ease = (t) => 1 - Math.pow(1 - t, 4)
    const tick = (now) => {
      if (!start) start = now
      const t = Math.min(1, (now - start - delay) / duration)
      if (t < 0) {
        raf = requestAnimationFrame(tick)
        return
      }
      const v = from + (to - from) * ease(t)
      shown.current = v
      el.textContent = fmt.current(v)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    el.textContent = fmt.current(from)
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration, delay])
  return <span ref={ref} className={cx('count', className)} />
}

/* ---------------- Delta chip (+12.4%) ---------------- */
export function Delta({ value, suffix = '%', className }: any) {
  const up = value >= 0
  return (
    <span className={cx('delta', up ? 'up' : 'down', className)}>
      <Icon name={up ? 'arrowUpRight' : 'arrowDownRight'} size={12} stroke={2.4} />
      {Math.abs(value)}
      {suffix}
    </span>
  )
}

/* ---------------- Chips ---------------- */
export function Chip({ tone = 'muted', dot = false, className, children, ...rest }: any) {
  return (
    <span className={cx('chip', tone, className)} {...rest}>
      {dot ? <i className="chip-dot" /> : null}
      {children}
    </span>
  )
}

const PRIORITY_TONE = { high: 'red', medium: 'amber', low: 'blue' }
export function Priority({ value }: any) {
  const v = String(value).toLowerCase()
  return (
    <Chip tone={PRIORITY_TONE[v] ?? 'muted'} className="priority">
      {v[0].toUpperCase() + v.slice(1)}
    </Chip>
  )
}

export function Kbd({ children }: any) {
  return <kbd className="kbd">{children}</kbd>
}

/* ---------------- Avatars ---------------- */
export function Avatar({ person, name, hue, size = 36, online, ring = false, className, style }: any) {
  const n = person?.name ?? name ?? '?'
  const h = person?.hue ?? hue ?? 240
  const on = online ?? person?.online
  return (
    <span
      className={cx('avatar', ring && 'ring', className)}
      style={{ width: size, height: size, '--h': h, fontSize: Math.max(10, size * 0.36), ...style }}
      title={n}
    >
      {initials(n)}
      {on != null ? <i className={cx('presence', on && 'on')} /> : null}
    </span>
  )
}

export function AvatarStack({ people, max = 4, size = 30, onAdd = undefined, addLabel = 'Add member' }: { people: { id: string | number; name: string; hue?: number }[]; max?: number; size?: number; onAdd?: () => void; addLabel?: string }) {
  const shown = people.slice(0, max)
  const extra = people.length - shown.length
  return (
    <span className="stack" style={{ '--s': `${size}px` }}>
      {shown.map((p, i) => (
        <Avatar key={p.id} name={p.name} hue={p.hue} size={size} ring className="stack-item" style={{ '--i': i }} />
      ))}
      {extra > 0 ? (
        <span className="avatar ring more" style={{ width: size, height: size }}>
          +{extra}
        </span>
      ) : null}
      {onAdd ? (
        <button type="button" className="stack-add" style={{ width: size, height: size }} onClick={onAdd} aria-label={addLabel} data-tip={addLabel}>
          <Icon name="plus" size={size * 0.5} stroke={2.4} />
        </button>
      ) : null}
    </span>
  )
}

/** Company letter-mark. */
export function Logo({ item, size = 38, className }: any) {
  return (
    <span className={cx('logo', className)} style={{ width: size, height: size, '--lc': item?.color ?? 'var(--accent)', fontSize: size * 0.42 }} aria-hidden="true">
      {(item?.glyph ?? item?.name ?? '?')[0]}
    </span>
  )
}

/* ---------------- Inputs ---------------- */
export function Checkbox({ checked, mixed = false, onChange, label }: any) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? 'mixed' : checked}
      aria-label={label}
      className={cx('check', checked && 'on', mixed && 'mixed')}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {mixed ? <path d="M4 8h8" /> : <path d="m3.6 8.3 2.8 2.8 6-6.2" />}
      </svg>
    </button>
  )
}

export function Toggle({ on, onChange, label, size = 'md', disabled }: any) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={cx('toggle', size, on && 'on')}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        if (disabled) return
        onChange(!on)
      }}
    >
      <i />
    </button>
  )
}

export function Field({ label, hint, children, className }: any) {
  return (
    <label className={cx('field', className)}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <small className="field-hint">{hint}</small> : null}
    </label>
  )
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className, autoFocus, label }: any) {
  return (
    <label className={cx('search-input', className)}>
      <Icon name="search" size={17} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} aria-label={label || String(placeholder).replace(/[….]+$/, '') || 'Search'} />
      {value ? (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search">
          <Icon name="close" size={14} stroke={2.2} />
        </button>
      ) : null}
    </label>
  )
}

/* ============================================================
   Segmented control with a sliding thumb. The thumb is placed
   by writing styles directly, so moving it never re-renders.
   items: [{ value, label, icon, count }] or strings
   ============================================================ */
export function Segmented({ items, value, onChange, size = 'md', className, iconOnly = false, label }: any) {
  const wrap = useRef(null)
  const thumb = useRef(null)
  useLayoutEffect(() => {
    const place = () => {
      const btn = wrap.current?.querySelector(`[data-key="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(value)) : String(value).replace(/["\\]/g, '\\$&')}"]`)
      if (!btn || !thumb.current) return
      thumb.current.style.width = `${btn.offsetWidth}px`
      thumb.current.style.transform = `translateX(${btn.offsetLeft}px)`
      thumb.current.style.opacity = '1'
    }
    place()
    // CRM: guard for environments without ResizeObserver (jsdom tests).
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(place)
    ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [value, items])
  return (
    <div className={cx('seg', size, iconOnly && 'icons', className)} ref={wrap} role="tablist" aria-label={label}>
      <span className="seg-thumb" ref={thumb} />
      {items.map((it) => {
        const item = typeof it === 'string' ? { value: it, label: it } : it
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={value === item.value}
            aria-label={iconOnly ? item.label : undefined}
            data-key={item.value}
            data-tip={iconOnly ? item.label : undefined}
            className={value === item.value ? 'on' : ''}
            onClick={() => onChange(item.value)}
          >
            {item.icon ? <Icon name={item.icon} size={size === 'sm' ? 15 : 17} /> : null}
            {iconOnly ? null : <span>{item.label}</span>}
            {item.count != null ? <em>{item.count}</em> : null}
          </button>
        )
      })}
    </div>
  )
}

/* ============================================================
   Popover — rendered in a portal and positioned against its
   anchor, so it is never clipped by a scrolling card.
   ============================================================ */
export function Popover({ open, onClose, anchor, align = 'end', className, children, width }: any) {
  const ref = useRef(null)
  useLayer(open, onClose)
  useLayoutEffect(() => {
    if (!open) return undefined
    const place = () => {
      const a = anchor.current?.getBoundingClientRect()
      const el = ref.current
      if (!a || !el) return
      /* measure in screen pixels, then write back in the popover's own (zoomed) pixels */
      const z = uiZoom()
      /* layout size (ignores the opening scale animation), converted to screen pixels */
      const w = el.offsetWidth * z
      const h = el.offsetHeight * z
      let left = align === 'end' ? a.right - w : align === 'center' ? a.left + a.width / 2 - w / 2 : a.left
      left = clamp(left, 10, window.innerWidth - w - 10)
      let top = a.bottom + 8
      const up = top + h > window.innerHeight - 10 && a.top - h - 8 > 10
      if (up) top = a.top - h - 8
      el.style.left = `${left / z}px`
      el.style.top = `${top / z}px`
      el.dataset.up = up ? '1' : '0'
      el.style.transformOrigin = `${align === 'end' ? 'right' : align === 'center' ? 'center' : 'left'} ${up ? 'bottom' : 'top'}`
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, anchor, align])

  useEffect(() => {
    if (!open) return undefined
    const down = (e) => {
      if (ref.current?.contains(e.target) || anchor.current?.contains(e.target)) return
      onClose()
    }
    document.addEventListener('pointerdown', down)
    return () => {
      document.removeEventListener('pointerdown', down)
    }
  }, [open, onClose, anchor])

  if (!open) return null
  return createPortal(
    <div ref={ref} className={cx('pop', className)} style={{ width }} role="menu">
      {children}
    </div>,
    tplPortalRoot(),
  )
}

export function MenuItem({ icon, children, onClick, tone, kbd, active }: any) {
  return (
    <button type="button" role="menuitem" className={cx('menu-item', tone, active && 'active')} onClick={onClick}>
      {icon ? <Icon name={icon} size={17} /> : null}
      <span>{children}</span>
      {kbd ? <Kbd>{kbd}</Kbd> : null}
      {active ? <Icon name="check" size={16} stroke={2.2} className="menu-check" /> : null}
    </button>
  )
}

/** "⋯" button with a menu. items: [{ label, icon, run, tone } | 'divider'] */
export function Menu({ items, icon = 'dotsH', label = 'More actions', align = 'end', className, size = 20 }: any) {
  const [open, setOpen] = useState(false)
  const anchor = useRef(null)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={cx('dots-btn', open && 'on', className)}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        <Icon name={icon} size={size} stroke={2.6} />
      </button>
      <Popover open={open} onClose={close} anchor={anchor} align={align}>
        {items.map((it, i) =>
          it === 'divider' ? (
            <hr key={`d${i}`} />
          ) : (
            <MenuItem
              key={it.label}
              icon={it.icon}
              tone={it.tone}
              onClick={(e) => {
                e.stopPropagation()
                close()
                it.run()
              }}
            >
              {it.label}
            </MenuItem>
          ),
        )}
      </Popover>
    </>
  )
}

/** Compact select built on Popover. options: [{ value, label, icon }] */
/** menuClassName styles the open list, e.g. a max height for long option lists. */
export function Select({ value, options, onChange, icon, label, className, menuClassName, align = 'start', block = false }: any) {
  const [open, setOpen] = useState(false)
  const anchor = useRef(null)
  const close = useCallback(() => setOpen(false), [])
  const current = options.find((o) => o.value === value) ?? options[0]
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={cx('select', open && 'on', block && 'block', className)}
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        aria-haspopup="listbox"
      >
        {icon || current?.icon ? <Icon name={current?.icon ?? icon} size={16} /> : null}
        <span>{current?.label}</span>
        <Icon name="chevDown" size={15} stroke={2.2} className="select-chev" />
      </button>
      <Popover open={open} onClose={close} anchor={anchor} align={align} className={cx('select-pop', menuClassName)}>
        {options.map((o) => (
          <MenuItem
            key={o.value}
            icon={o.icon}
            active={o.value === value}
            onClick={() => {
              onChange(o.value)
              close()
            }}
          >
            {o.label}
          </MenuItem>
        ))}
      </Popover>
    </>
  )
}

/* ============================================================
   Modal + Drawer. `open` false plays the exit animation; the
   store unmounts the content a moment later.
   ============================================================ */
/**
 * Keeps a popup on the page while it is open and for its closing animation,
 * then takes it off. A popup that was never opened is not drawn at all, so
 * loading a page never flashes its closed popups.
 */
function usePresence(open, exitMs = 280) {
  const [present, setPresent] = useState(open)
  useEffect(() => {
    if (open) {
      setPresent(true)
      return undefined
    }
    const timer = window.setTimeout(() => setPresent(false), exitMs)
    return () => window.clearTimeout(timer)
  }, [open, exitMs])
  return open || present
}

/* ============================================================
   Layer stack — modals, drawers and popovers register while open,
   so Escape closes only the top one (a modal over a drawer no
   longer closes both), and only the top dialog traps focus.
   ============================================================ */
const layerStack: number[] = []
let layerSeq = 0
const isTopLayer = (id: number) => layerStack[layerStack.length - 1] === id

function useLayer(open, onClose) {
  const idRef = useRef(0)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return undefined
    const id = ++layerSeq
    idRef.current = id
    layerStack.push(id)
    const key = (e) => {
      if (e.key !== 'Escape' || !isTopLayer(id)) return
      e.stopPropagation()
      closeRef.current?.()
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      const at = layerStack.indexOf(id)
      if (at >= 0) layerStack.splice(at, 1)
    }
  }, [open])
  return idRef
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),[contenteditable="true"]'

/* Moves focus into the dialog when it opens, keeps Tab inside it while it is
   the top layer, and gives focus back to whatever opened it when it closes. */
function useFocusTrap(open, boxRef, layerRef) {
  // Remember the opener in the render that opens the dialog: by the time effects run, an
  // autoFocus field inside the dialog has already taken focus, and it is gone on close.
  const [openerAtOpen] = useState(() => (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null))
  const openerRef = useRef<HTMLElement | null>(openerAtOpen)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) openerRef.current = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
  }
  useEffect(() => {
    if (!open) return undefined
    const box0 = boxRef.current as HTMLElement | null
    const captured = openerRef.current
    // Never return focus into the dialog itself (it is about to disappear).
    const opener = captured && !box0?.contains(captured) && captured !== document.body ? captured : null
    const raf = window.requestAnimationFrame(() => {
      const box = boxRef.current as HTMLElement | null
      if (!box || box.contains(document.activeElement)) return
      const auto = box.querySelector('[autofocus],[data-autofocus]') as HTMLElement | null
      const body = box.querySelector('.modal-body, .drawer-body') as HTMLElement | null
      const first = (auto || body?.querySelector(FOCUSABLE) || box.querySelector(FOCUSABLE)) as HTMLElement | null
      ;(first || box).focus({ preventScroll: true })
    })
    const onKey = (e) => {
      if (e.key !== 'Tab' || !isTopLayer(layerRef.current)) return
      const box = boxRef.current as HTMLElement | null
      if (!box) return
      const items = Array.from(box.querySelectorAll(FOCUSABLE)).filter((el: any) => el.offsetParent !== null || el === document.activeElement) as HTMLElement[]
      if (!items.length) {
        e.preventDefault()
        box.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (!box.contains(document.activeElement)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey)
      if (opener && document.contains(opener) && typeof opener.focus === 'function') opener.focus({ preventScroll: true })
    }
  }, [open, boxRef, layerRef])
}

function useEscape(open, onClose) {
  const layer = useLayer(open, onClose)
  useEffect(() => {
    if (!open) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])
  return layer
}

/* A dialog with unsaved input asks before Escape, the backdrop or the X
   throw it away. Pass `dirty` (and optionally `confirmMessage`). */
function useGuardedClose(onClose, dirty, confirmMessage) {
  return useCallback(() => {
    if (dirty && typeof window !== 'undefined' && !window.confirm(confirmMessage || 'Discard your unsaved changes?')) return
    onClose?.()
  }, [onClose, dirty, confirmMessage])
}

export function Modal({ open, onClose, title, sub, icon, width = 480, children, footer, className, dirty = false, confirmMessage }: any) {
  const close = useGuardedClose(onClose, dirty, confirmMessage)
  const layer = useEscape(open, close)
  const box = useRef(null)
  useFocusTrap(open, box, layer)
  const present = usePresence(open)
  if (!present) return null
  return createPortal(
    <div className={cx('veil', !open && 'out')} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} tabIndex={-1} className={cx('modal', className)} style={{ width, maxWidth: 'calc(100vw - 24px)' }} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <header className="modal-head">
          {icon ? (
            <span className="modal-ic">
              <Icon name={icon} size={20} />
            </span>
          ) : null}
          <div>
            <h3>{title}</h3>
            {sub ? <p>{sub}</p> : null}
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </header>
        {children ? <div className="modal-body">{children}</div> : <div className="modal-gap" />}
        {footer ? <footer className="modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    tplPortalRoot(),
  )
}

export function Drawer({ open, onClose, title, children, footer, width = 460, head, dirty = false, confirmMessage }: any) {
  const close = useGuardedClose(onClose, dirty, confirmMessage)
  const layer = useEscape(open, close)
  const box = useRef(null)
  useFocusTrap(open, box, layer)
  const present = usePresence(open)
  if (!present) return null
  return createPortal(
    <div className={cx('veil drawer-veil', !open && 'out')} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <aside ref={box} tabIndex={-1} className="drawer" style={{ width, maxWidth: '100vw' }} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <header className="drawer-head">
          {head ?? <h3>{title}</h3>}
          <button type="button" className="icon-btn" onClick={close} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="drawer-body">{children}</div>
        {footer ? <footer className="drawer-foot">{footer}</footer> : null}
      </aside>
    </div>,
    tplPortalRoot(),
  )
}

/* ---------------- Progress ring ---------------- */
export function Ring({ value, size = 96, stroke = 9, color = 'var(--accent)', track = 'var(--soft-2)', children, className, delay = 0 }: any) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = clamp(value, 0, 1)
  return (
    <div className={cx('ring', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          className="ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{ '--c': c, '--rd': `${delay}ms` }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-body">{children}</div>
    </div>
  )
}

/* ---------------- Linear progress ---------------- */
export function Progress({ value, color, className, thin = false }: any) {
  return (
    <span className={cx('progress', thin && 'thin', className)}>
      <i style={{ transform: `scaleX(${clamp(value, 0, 100) / 100})`, background: color }} />
    </span>
  )
}

/* ---------------- Card ---------------- */
export function Card({ as: Tag = 'section', d = 0, k = 0, className, style, children, ...rest }: any) {
  return (
    <Tag className={cx('card', className)} style={{ '--d': `calc(${d}ms * var(--stagger, 1))`, '--k': k, ...style }} {...rest}>
      {children}
    </Tag>
  )
}

export function CardHead({ title, sub, children, i = 0 }: any) {
  return (
    <header className="card-head rv" style={{ '--i': i }}>
      <div>
        <h3>{title}</h3>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children ? <div className="card-actions">{children}</div> : null}
    </header>
  )
}

/* ---------------- Page header with a word-by-word title ---------------- */
export function PageHead({ title, sub, eyebrow, children }: any) {
  const words = title.split(' ')
  return (
    <header className="page-head">
      <div>
        {eyebrow ? (
          <span className="page-eyebrow rv" style={{ '--i': 0 }}>
            {eyebrow}
          </span>
        ) : null}
        <h1 aria-label={title}>
          {words.map((w, i) => (
            <span key={`${w}-${i}`} className="word" style={{ '--i': i }} aria-hidden="true">
              {w}
              {i < words.length - 1 ? ' ' : ''}
            </span>
          ))}
        </h1>
        {sub ? (
          <p className="rv" style={{ '--i': words.length }}>
            {sub}
          </p>
        ) : null}
      </div>
      {children ? (
        <div className="page-actions rv" style={{ '--i': words.length + 1 }}>
          {children}
        </div>
      ) : null}
    </header>
  )
}

export function Empty({ icon = 'search', title, body, action }: any) {
  return (
    <div className="empty">
      <span className="empty-ic">
        <Icon name={icon} size={22} />
      </span>
      <strong>{title}</strong>
      {body ? <p>{body}</p> : null}
      {action}
    </div>
  )
}
