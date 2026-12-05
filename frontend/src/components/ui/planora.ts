// Shared Planora class strings (Dashboard 26 shell.css `.pop` / `.menu-item`),
// so every floating surface — select, dropdown, context menu, popover —
// looks the same. Sizes are template px × --pl-z.

/** Floating panel: white card, hairline, pop shadow, 18px corners. */
export const PL_POPOVER_SURFACE =
  "rounded-[var(--pl-rz-menu)] border border-pl-line bg-pl-card p-[calc(7px*var(--pl-z))] text-pl-ink shadow-pl-pop";

/** One row in a menu or list of options. */
export const PL_MENU_ITEM =
  "relative flex min-h-[var(--pl-h-menu-item)] w-full cursor-default select-none items-center gap-[calc(11px*var(--pl-z))] rounded-[var(--pl-rz-btn-sm)] px-[calc(12px*var(--pl-z))] text-[length:var(--pl-fs)] font-[550] text-pl-ink-2 outline-none transition-colors duration-150 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-pl-soft focus:text-pl-ink data-[highlighted]:bg-pl-soft data-[highlighted]:text-pl-ink [&_svg]:size-[var(--pl-icon)] [&_svg]:shrink-0 [&_svg]:text-pl-muted [&_svg]:transition-colors focus:[&_svg]:text-pl-accent data-[highlighted]:[&_svg]:text-pl-accent";

/** Small uppercase heading inside a menu. */
export const PL_MENU_LABEL =
  "px-[calc(12px*var(--pl-z))] pb-[calc(4px*var(--pl-z))] pt-[calc(8px*var(--pl-z))] text-[length:var(--pl-fs-2xs)] font-bold uppercase tracking-[0.7px] text-pl-muted";

/** Divider between menu groups. */
export const PL_MENU_SEPARATOR = "mx-1 my-1.5 h-px bg-pl-line";

/** Radix open/close motion shared by every floating surface. */
export const PL_POP_MOTION =
  "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";

/** Modal veil (template `.veil`): navy wash with a soft blur. */
export const PL_VEIL =
  "fixed inset-0 z-50 bg-[rgba(16,18,44,0.34)] backdrop-blur-[6px] dark:bg-[rgba(3,4,14,0.6)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0";

/** Centered modal panel (template `.modal`): 28px corners, pop shadow. */
export const PL_MODAL_SURFACE =
  "rounded-[var(--pl-rz-card)] border-0 bg-pl-card p-[var(--pl-pad-modal)] text-pl-ink shadow-pl-pop";

/** Modal / drawer title and description. */
export const PL_MODAL_TITLE = "text-[length:var(--pl-fs-title)] font-[750] leading-tight tracking-[-0.4px] text-pl-ink";
export const PL_MODAL_DESC = "text-[length:calc(13px*var(--pl-z))] leading-relaxed text-pl-muted";

/** Round close button in the corner of a modal or drawer. */
export const PL_CLOSE_BTN =
  "absolute right-[calc(18px*var(--pl-z))] top-[calc(18px*var(--pl-z))] flex h-[calc(34px*var(--pl-z))] w-[calc(34px*var(--pl-z))] items-center justify-center rounded-[var(--pl-rz-btn-sm)] bg-pl-soft text-pl-muted transition-colors hover:bg-pl-soft-2 hover:text-pl-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-pl-accent disabled:pointer-events-none [&_svg]:size-[calc(16px*var(--pl-z))]";

/** Template tooltip (`.tip`): solid navy chip. */
export const PL_TIP =
  "rounded-[calc(9px*var(--pl-z))] border-0 bg-pl-solid px-[calc(10px*var(--pl-z))] py-[calc(6px*var(--pl-z))] text-[length:var(--pl-fs-xs)] font-semibold text-pl-on-solid shadow-pl-pop";
