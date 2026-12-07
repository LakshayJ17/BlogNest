import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** A dashboard section title with an optional note or controls on the right. */
export function SectionHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
      <h2 id={id} className="font-serif text-2xl font-medium tracking-[-0.01em] text-ink">
        {title}
      </h2>
      {typeof children === "string" ? <p className="font-mono text-xs text-muted">{children}</p> : children}
    </div>
  );
}

/** A row of toggle buttons where exactly one is on, like a time range picker. */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "focus-ring cursor-pointer rounded-md px-3 py-1.5 font-mono text-xs transition-colors",
            value === option.value ? "bg-accent-soft text-accent-strong" : "text-muted hover:bg-bone hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
