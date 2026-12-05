import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-[18px] group-[.toaster]:border-0 group-[.toaster]:bg-pl-solid group-[.toaster]:font-sans group-[.toaster]:text-pl-on-solid group-[.toaster]:shadow-pl-pop",
          description: "group-[.toast]:text-pl-on-solid group-[.toast]:opacity-70",
          actionButton: "group-[.toast]:bg-pl-accent group-[.toast]:text-white",
          cancelButton: "group-[.toast]:bg-white/10 group-[.toast]:text-pl-on-solid",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
