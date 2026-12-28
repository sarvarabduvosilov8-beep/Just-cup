import { useEffect, useState, type ComponentType } from "react";

type TemplatePreviewProps = { label: string; accent?: string };

/** Deliberately client-only dynamic import of the Remotion Player composition. */
export function LazyTemplatePreview({ label, accent }: TemplatePreviewProps) {
  const [Preview, setPreview] = useState<ComponentType<TemplatePreviewProps> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import("./TemplatePreview")
      .then((module) => {
        if (!cancelled) setPreview(() => module.TemplatePreview);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!Preview) {
    return (
      <div className="grid aspect-[9/16] w-full max-w-[128px] place-items-center rounded-xl border border-border bg-black/40 text-[9px] text-muted-foreground">
        Preview…
      </div>
    );
  }
  return (
    <div className="w-full max-w-[132px]">
      <Preview label={label} accent={accent} />
    </div>
  );
}
