import type { QualityPreset } from "./quality";

export type ExportLayoutId = "vertical" | "square" | "landscape";

export type ExportLayout = {
  id: ExportLayoutId;
  label: string;
  ratio: string;
  aspectWidth: number;
  aspectHeight: number;
};

export const EXPORT_LAYOUTS: readonly ExportLayout[] = [
  { id: "vertical", label: "Tik", ratio: "9:16", aspectWidth: 9, aspectHeight: 16 },
  { id: "square", label: "Kvadrat", ratio: "1:1", aspectWidth: 1, aspectHeight: 1 },
  { id: "landscape", label: "Gorizontal", ratio: "16:9", aspectWidth: 16, aspectHeight: 9 },
];

export const DEFAULT_EXPORT_LAYOUT: ExportLayoutId = "vertical";

export function getLayoutDimensions(
  quality: Pick<QualityPreset, "width" | "height">,
  layout: ExportLayoutId,
): { width: number; height: number } {
  const shortSide = Math.min(quality.width, quality.height);
  const longSide = Math.max(quality.width, quality.height);

  if (layout === "square") return { width: shortSide, height: shortSide };
  if (layout === "landscape") return { width: longSide, height: shortSide };
  return { width: shortSide, height: longSide };
}
