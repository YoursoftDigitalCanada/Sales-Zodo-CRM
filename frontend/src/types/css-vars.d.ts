import "react";

// Allow CSS custom properties (`--i`, `--kc`, …) in inline styles; the
// Planora template and kit drive their animations and colours through them.
declare module "react" {
  interface CSSProperties {
    [key: `--${string}`]: string | number | undefined;
  }
}
