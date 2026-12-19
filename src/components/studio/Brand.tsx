import { Link } from "@tanstack/react-router";
import { Instagram, MessageCircle, Send } from "lucide-react";
import type { StudioStatus } from "@/lib/studio/limits";

const SOCIALS = [
  { label: "Instagram: @justlsarvar", href: "https://instagram.com/justlsarvar", Icon: Instagram },
  { label: "Telegram kanal: @strywm", href: "https://t.me/strywm", Icon: Send },
  { label: "Shaxsiy Telegram: @abduvosilovs", href: "https://t.me/abduvosilovs", Icon: MessageCircle },
] as const;

export function UsageBadge({ status }: { status: StudioStatus }) {
  if (status.backendReady === false) {
    return (
      <span className="shrink-0 rounded-full border border-destructive/50 px-3 py-1 text-xs text-destructive">
        baza ulanmagan
      </span>
    );
  }
  return status.isAdmin ? (
    <span className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
      VIP · cheksiz
    </span>
  ) : (
    <span className="shrink-0 rounded-full border border-border px-3 py-1 font-mono text-xs text-muted-foreground">
      bugun {Math.min(status.usedToday, status.limit)}/{status.limit}
    </span>
  );
}

export function Brand() {
  return (
    <header className="flex items-center justify-between gap-3">
      <Link to="/" className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-card">
          <svg viewBox="0 0 64 64" className="size-5" aria-hidden="true">
            <path
              d="M12 20l12 12-12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x="34" y="16" width="16" height="32" rx="3" className="fill-primary" />
          </svg>
        </span>
        <span className="truncate text-lg font-semibold tracking-tight">JustCup</span>
      </Link>
      <nav aria-label="Ijtimoiy tarmoqlar" className="flex shrink-0 items-center gap-1">
        {SOCIALS.map((social) => (
          <a
            key={social.href}
            href={social.href}
            target="_blank"
            rel="noreferrer"
            aria-label={social.label}
            title={social.label}
            className="grid size-9 place-items-center rounded-full text-muted-foreground transition hover:text-foreground"
          >
            <social.Icon className="size-[18px]" aria-hidden="true" />
          </a>
        ))}
      </nav>
    </header>
  );
}
