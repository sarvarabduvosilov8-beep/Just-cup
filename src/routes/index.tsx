import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import { Brand, UsageBadge } from "@/components/studio/Brand";
import { Studio } from "@/components/studio/Studio";
import { studioStatusQuery } from "@/lib/studio/status-query";

const TITLE = "JustCup — qo‘shiqdan kod uslubidagi video";
const DESCRIPTION =
  "Qo‘shiq yoki video yuklang: JustCup so‘zlarini aniqlab, ularni kod kabi yozib chiqadigan vertikal MP4 videoni o‘zi tayyorlaydi.";

// The home route ships no og:image, so serve-time hosting can inject the project's social preview.
export const Route = createFileRoute("/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(studioStatusQuery),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
  errorComponent: ({ error }: ErrorComponentProps) => (
    <p className="p-8 text-center text-sm text-muted-foreground">Sahifa ochilmadi{error instanceof Error ? `: ${error.message}` : ""}</p>
  ),
  notFoundComponent: () => <p className="p-8 text-center text-sm text-muted-foreground">Sahifa topilmadi.</p>,
});

function Index() {
  const { data: status } = useSuspenseQuery(studioStatusQuery);
  return (
    <>
      <div className="neon-backdrop" aria-hidden="true" />
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col gap-6 px-4 pt-5 pb-10">
        <Brand />
        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-xs text-muted-foreground">{"// lyrics.js"}</p>
            <UsageBadge status={status} />
          </div>
          <h1 className="mt-2 text-3xl leading-tight font-semibold tracking-tight text-balance">
            Qo‘shiq so‘zlari <span className="text-primary">kod</span> bo‘lib yoziladi
            <span className="caret ml-1.5" aria-hidden="true" />
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Faylni yuklang — qolganini o‘zimiz qilamiz: so‘zlarni aniqlaymiz, videoni chizamiz va tayyor MP4 ni
            pastda beramiz.
          </p>
        </div>
        <Studio status={status} />
        <footer className="mt-auto pt-4 text-center text-xs text-muted-foreground">
          <Link to="/admin" className="underline-offset-4 hover:underline">
            Admin
          </Link>
        </footer>
      </main>
    </>
  );
}
