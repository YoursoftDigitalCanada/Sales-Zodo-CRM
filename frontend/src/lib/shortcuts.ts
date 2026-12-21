/** True on macOS / iOS, where shortcuts use ⌘ and ⌥; elsewhere they use Ctrl and Alt. */
export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/**
 * Turns a shortcut written the Mac way ("⌘⇧E", "⌘K", "Alt+C") into the keys the
 * user actually presses: unchanged on a Mac, "Ctrl+Shift+E" on Windows and Linux.
 */
export function formatShortcut(shortcut: string, mac = isMacPlatform()): string {
  if (mac) return shortcut.replace(/^Alt\+/, "⌥");
  const parts: string[] = [];
  let rest = shortcut;
  const take = (symbol: string, name: string) => {
    if (rest.includes(symbol)) {
      parts.push(name);
      rest = rest.split(symbol).join("");
    }
  };
  take("⌘", "Ctrl");
  take("⌥", "Alt");
  take("⇧", "Shift");
  return [...parts, rest].filter(Boolean).join("+");
}
