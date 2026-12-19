import { Loader2, MapPin, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Place } from "@/types";
import { searchPlaces } from "@/services/geocode";
import { cn } from "@/utils/cn";

export interface PlaceInputProps {
  icon: React.ReactNode;
  placeholder: string;
  value: Place | null;
  onSelect: (p: Place | null) => void;
  size?: "sm" | "md";
  borderless?: boolean;
  blueprint?: boolean;
  className?: string;
  inputId?: string;
}

/**
 * Google-style autocomplete input backed by Google Places (New) or Photon (OSM).
 * Always stays strictly synchronized when `value` is populated or swapped externally (e.g. preset chips).
 */
export function PlaceInput({
  icon,
  placeholder,
  value,
  onSelect,
  size = "sm",
  borderless = false,
  blueprint = false,
  className,
  inputId,
}: PlaceInputProps) {
  const [query, setQuery] = useState(value?.label ?? "");
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const userTypingRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Sync external updates (preset chip click, swap button, clear) immediately
  useEffect(() => {
    if (value) {
      setQuery(value.label);
      setOpen(false);
      setResults([]);
      userTypingRef.current = false;
    } else if (!userTypingRef.current) {
      setQuery("");
      setResults([]);
    }
  }, [value]);

  useEffect(() => {
    if (!userTypingRef.current || query.trim().length < 2) {
      setResults([]);
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    const t = window.setTimeout(async () => {
      setBusy(true);
      try {
        const places = await searchPlaces(query, controller.signal);
        if (!controller.signal.aborted) {
          setResults(places);
          setOpen(true);
        }
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 300);
    return () => {
      window.clearTimeout(t);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div ref={wrapRef} className={cn("relative min-w-[180px] flex-1", className)}>
      <div
        className={cn(
          "flex items-center gap-2 transition-colors",
          borderless
            ? "h-9 rounded-sm bg-transparent px-2.5 focus-within:bg-surface-3/40"
            : blueprint
              ? cn(
                  "rounded-sm border border-[#4E463A] bg-[#0F0E0C]/85 px-3 focus-within:border-[#9E8F76]",
                  size === "md" ? "h-12" : "h-10",
                )
              : cn(
                  "rounded-sm border border-line bg-surface-2 px-3 focus-within:border-line-strong",
                  size === "md" ? "h-12" : "h-10",
                ),
        )}
        style={
          blueprint
            ? {
                backgroundImage:
                  "linear-gradient(to right, rgba(215, 200, 170, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(215, 200, 170, 0.06) 1px, transparent 1px)",
                backgroundSize: "14px 14px",
              }
            : undefined
        }
      >
        <span className="shrink-0 text-ink-2">{icon}</span>
        <input
          id={inputId}
          value={query}
          onChange={(e) => {
            userTypingRef.current = true;
            setQuery(e.target.value);
            if (value) onSelect(null);
          }}
          onFocus={() => results.length > 0 && setOpen(true)}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          className={cn("min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3", size === "md" ? "text-lg" : "text-sm")}
        />
        {busy ? (
          <Loader2 size={14} className="shrink-0 animate-spin text-ink-2" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              userTypingRef.current = false;
              setQuery("");
              onSelect(null);
              setResults([]);
              setOpen(false);
            }}
            className="-m-1 shrink-0 p-1 text-ink-2 transition-colors hover:text-ink"
            aria-label={placeholder ? `Clear ${placeholder}` : "Clear location"}
          >
            <X size={14} />
          </button>
        ) : (
          <Search size={14} className="shrink-0 text-ink-2" />
        )}
      </div>

      {open && results.length > 0 && (
        <ul className="hud-scroll absolute left-0 right-0 top-[calc(100%+4px)] z-50 max-h-60 overflow-auto rounded-sm border border-line bg-surface-2 py-1 shadow-none">
          {results.map((r, i) => (
            <li key={`${r.lat}-${r.lng}-${i}`}>
              <button
                type="button"
                onClick={() => {
                  userTypingRef.current = false;
                  setQuery(r.label);
                  onSelect(r);
                  setOpen(false);
                }}
                className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-3"
              >
                <MapPin size={14} className="mt-0.5 shrink-0 text-ink-2" />
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">{r.label}</span>
                  {r.sublabel && <span className="block truncate text-xs text-ink-2">{r.sublabel}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
