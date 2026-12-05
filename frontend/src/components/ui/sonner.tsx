import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-[var(--pl-rz-tile)] group-[.toaster]:border-pl-line group-[.toaster]:bg-pl-card group-[.toaster]:font-sans group-[.toaster]:text-pl-ink group-[.toaster]:shadow-pl-pop",
          description: "group-[.toast]:text-pl-muted",
          actionButton: "group-[.toast]:bg-pl-accent group-[.toast]:text-white",
          cancelButton: "group-[.toast]:bg-pl-soft group-[.toast]:text-pl-muted",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
