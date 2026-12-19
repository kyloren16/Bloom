import { Check, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function ShareLinkButton({ getUrl, label, className }: {
  getUrl: () => string;
  label: string;
  className: string;
}) {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  const copy = async () => {
    const url = getUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this Bloom link", url);
    }
  };

  return (
    <button type="button" onClick={() => void copy()} aria-label={label} title={copied ? "Link copied" : label} className={className}>
      {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
      <span className="sr-only" role="status">{copied ? "Link copied" : ""}</span>
    </button>
  );
}
