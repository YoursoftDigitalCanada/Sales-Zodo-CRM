import React, { useCallback, useEffect, useRef, useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Loader2, MapPin } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PL_MENU_ITEM, PL_POP_MOTION, PL_POPOVER_SURFACE } from "@/components/ui/planora";
import { cn } from "@/lib/utils";
import {
  autocompleteAddress,
  getPlaceDetails,
  type PlaceDetailsResult,
  type AddressSuggestion,
} from "@/services/address/address-service";

function createFallbackDetails(suggestion: AddressSuggestion): PlaceDetailsResult {
  return {
    placeId: suggestion.placeId,
    formattedAddress: suggestion.description,
    lat: 0,
    lng: 0,
    addressLine1: suggestion.description,
    city: "",
    state: "",
    postalCode: "",
    country: "",
    locationType: "",
    types: [],
    url: null,
    viewport: null,
  };
}

type AddressAutocompleteInputProps = Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  onSelectAddress?: (details: PlaceDetailsResult) => void | Promise<void>;
  containerClassName?: string;
  suggestionListClassName?: string;
  iconClassName?: string;
  minChars?: number;
};

export default function AddressAutocompleteInput({
  value,
  onValueChange,
  onSelectAddress,
  containerClassName,
  suggestionListClassName,
  iconClassName,
  className,
  minChars = 3,
  disabled,
  autoComplete,
  ...inputProps
}: AddressAutocompleteInputProps) {
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const handleInputChange = useCallback((nextValue: string) => {
    onValueChange(nextValue);

    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }

    if (disabled || nextValue.trim().length < minChars) {
      setSuggestions([]);
      setIsOpen(false);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    debounceRef.current = window.setTimeout(async () => {
      try {
        const results = await autocompleteAddress(nextValue.trim());
        setSuggestions(results);
        setHighlighted(-1);
        setIsOpen(results.length > 0);
      } catch {
        setSuggestions([]);
        setIsOpen(false);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  }, [disabled, minChars, onValueChange]);

  const handleSelectSuggestion = useCallback(async (suggestion: AddressSuggestion) => {
    onValueChange(suggestion.description);
    setSuggestions([]);
    setIsOpen(false);

    if (!onSelectAddress) return;

    try {
      const details = await getPlaceDetails(suggestion.placeId);
      await onSelectAddress(details || createFallbackDetails(suggestion));
    } catch {
      await onSelectAddress(createFallbackDetails(suggestion));
    }
  }, [onSelectAddress, onValueChange]);

  const open = isOpen && suggestions.length > 0;

  /* arrow keys move through the suggestions, Enter picks one, Escape closes the list */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    inputProps.onKeyDown?.(event);
    if (event.defaultPrevented || !open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlighted((current) => (current + step + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" && highlighted >= 0) {
      event.preventDefault();
      void handleSelectSuggestion(suggestions[highlighted]);
    }
  };

  /* Escape closes only the list. A dialog around the form listens for Escape on
     the document before the input sees it, so catch it on the window first. */
  useEffect(() => {
    if (!open) return undefined;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      setIsOpen(false);
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [open]);

  /* The list floats in its own layer (a Radix popover) so fields further down a
     form or dialog can't paint over it, and long forms can't clip it. */
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => !next && setIsOpen(false)}>
      <PopoverPrimitive.Anchor asChild>
        <div className={cn("relative", containerClassName)} ref={containerRef}>
          <MapPin className={cn("absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground", iconClassName)} />
          <Input
            {...inputProps}
            value={value}
            onChange={(event) => handleInputChange(event.target.value)}
            onKeyDown={handleKeyDown}
            autoComplete={autoComplete || "off"}
            disabled={disabled}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            className={cn(className, "pl-10 pr-10")}
          />

          {isSearching ? (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : null}
        </div>
      </PopoverPrimitive.Anchor>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          side="bottom"
          sideOffset={6}
          collisionPadding={12}
          /* typing stays in the input */
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          /* clicks back in the field keep the list open */
          onInteractOutside={(event) => {
            if (containerRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          className={cn(
            PL_POPOVER_SURFACE,
            PL_POP_MOTION,
            "z-[60] max-h-[min(296px,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] min-w-[240px] overflow-y-auto",
            suggestionListClassName,
          )}
        >
          <div role="listbox" aria-label="Address suggestions">
          {suggestions.map((suggestion, index) => (
            <button
              key={`${suggestion.placeId}-${index}`}
              type="button"
              role="option"
              aria-selected={index === highlighted}
              data-highlighted={index === highlighted ? "" : undefined}
              className={cn(PL_MENU_ITEM, "cursor-pointer py-[calc(8px*var(--pl-z))] text-left hover:bg-pl-soft hover:text-pl-ink")}
              /* keep focus in the input while picking */
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHighlighted(index)}
              onClick={() => void handleSelectSuggestion(suggestion)}
            >
              <MapPin />
              <span className="min-w-0 flex-1 truncate">{suggestion.description}</span>
            </button>
          ))}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
