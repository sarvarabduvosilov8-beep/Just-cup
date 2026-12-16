import { queryOptions } from "@tanstack/react-query";
import { getStudioStatus } from "@/lib/studio.functions";

export const studioStatusQuery = queryOptions({
  queryKey: ["studio-status"],
  queryFn: () => getStudioStatus(),
});
