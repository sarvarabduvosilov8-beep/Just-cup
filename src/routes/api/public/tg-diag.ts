import { createFileRoute } from "@tanstack/react-router";

// Public diagnostics were temporary and have been disabled to prevent anonymous third-party API calls.
export const Route = createFileRoute("/api/public/tg-diag")({
  server: {
    handlers: {
      GET: async () => new Response("Not found", { status: 404 }),
    },
  },
});
