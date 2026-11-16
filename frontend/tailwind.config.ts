import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ['Inter', 'Urbanist', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'system-ui', 'sans-serif'],
        display: ['Inter', 'Urbanist', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
        },
        brand: {
          DEFAULT: "hsl(var(--brand))",
          active: "hsl(var(--brand-active))",
          surface: "hsl(var(--brand-active-surface))",
          hover: "hsl(var(--brand-hover-surface))",
        },
        subtle: "hsl(var(--surface-subtle))",
        sunken: "hsl(var(--surface-sunken))",
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
        "hero-bg": "hsl(var(--hero-bg))",
        "section-dark": {
          DEFAULT: "hsl(var(--section-dark))",
          foreground: "hsl(var(--section-dark-foreground))",
        },
        "body-text": "hsl(var(--body-text))",
        "table-head": "hsl(var(--table-head))",
        "badge-orange": "hsl(var(--badge-orange))",
        "badge-green": "hsl(var(--badge-green))",
        "badge-purple": "hsl(var(--badge-purple))",
        "badge-teal": "hsl(var(--badge-teal))",
        "brand-green": "hsl(var(--brand-green))",
        "brand-cyan": "hsl(var(--brand-cyan))",
        "brand-yellow": "hsl(var(--brand-yellow))",
        "brand-orange": "hsl(var(--brand-orange))",
      },
      borderRadius: {
        sm: "0.5rem",
        md: "0.625rem",
        lg: "0.875rem",
        xl: "1rem",
        "2xl": "1.25rem",
        "3xl": "1.5rem",
        control: "var(--radius-control)",
        inner: "var(--radius-inner)",
        card: "var(--radius-card)",
        panel: "var(--radius-panel)",
        modal: "var(--radius-modal)",
      },
      boxShadow: {
        sm: "0 1px 2px rgba(20, 20, 50, 0.04)",
        DEFAULT: "0 1px 2px rgba(20, 20, 50, 0.05)",
        md: "0 1px 2px rgba(20, 20, 50, 0.04), 0 2px 10px rgba(20, 20, 50, 0.04)",
        lg: "0 4px 14px -4px rgba(20, 20, 50, 0.10)",
        xl: "0 6px 18px rgba(20, 20, 50, 0.06)",
        "2xl": "0 16px 40px -16px rgba(20, 20, 50, 0.18)",
        soft: "0 1px 2px rgba(20, 20, 50, 0.04), 0 1px 3px rgba(20, 20, 50, 0.03)",
        card: "0 2px 10px rgba(0, 0, 0, 0.02)",
        panel: "0 6px 18px rgba(20, 20, 50, 0.04)",
        pop: "0 16px 40px -12px rgba(20, 20, 50, 0.18), 0 4px 12px rgba(20, 20, 50, 0.06)",
        glow: "0 0 0 3px hsl(var(--primary) / 0.16)",
        "inner-soft": "inset 0 1px 0 rgba(255, 255, 255, 0.7)",
      },
      fontSize: {
        micro: ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.02em" }],
        caption: ["0.75rem", { lineHeight: "1.1rem" }],
        "body-sm": ["0.8125rem", { lineHeight: "1.25rem" }],
        body: ["0.875rem", { lineHeight: "1.375rem" }],
        "body-lg": ["1rem", { lineHeight: "1.5rem" }],
        section: ["0.9375rem", { lineHeight: "1.375rem", letterSpacing: "-0.01em" }],
        "page-title": ["1.375rem", { lineHeight: "1.65rem", letterSpacing: "-0.02em" }],
        display: ["1.5rem", { lineHeight: "1.9rem", letterSpacing: "-0.025em" }],
      },
      keyframes: {
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
