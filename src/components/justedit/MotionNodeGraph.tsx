import { useMemo } from "react";
import { Background, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { JustEditProject } from "@/lib/justedit/schema";

type MotionNodeGraphProps = {
  project: JustEditProject;
  selectedLayerId: string | null;
  onSelectLayer: (layerId: string) => void;
};

/** React Flow node graph of the layer hierarchy (parent → child) for the Motion Studio. */
export function MotionNodeGraph({
  project,
  selectedLayerId,
  onSelectLayer,
}: MotionNodeGraphProps) {
  const nodes = useMemo<Node[]>(
    () =>
      project.layers.map((layer, index) => ({
        id: layer.id,
        position: { x: (index % 3) * 190, y: Math.floor(index / 3) * 96 },
        data: { label: `${layer.kind} · ${layer.name}`.slice(0, 28) },
        style: {
          width: 164,
          fontSize: 10,
          borderRadius: 10,
          border: `1px solid ${layer.id === selectedLayerId ? "#2FB8B0" : "rgba(255,255,255,0.14)"}`,
          background: layer.id === selectedLayerId ? "#2FB8B0" : "#0c1018",
          color: layer.id === selectedLayerId ? "#03040a" : "#e6e8ee",
        },
      })),
    [project.layers, selectedLayerId],
  );

  const edges = useMemo<Edge[]>(
    () =>
      project.layers
        .filter((layer) => layer.parentId)
        .map((layer) => ({
          id: `${layer.parentId}-${layer.id}`,
          source: layer.parentId as string,
          target: layer.id,
          animated: true,
          style: { stroke: "#2FB8B0", strokeWidth: 1.4 },
        })),
    [project.layers],
  );

  if (project.layers.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border p-2 text-[10px] text-muted-foreground">
        Node graph uchun qatlam qo‘shing.
      </p>
    );
  }

  return (
    <div className="h-44 w-full overflow-hidden rounded-lg border border-border bg-black/40">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        minZoom={0.35}
        maxZoom={1.4}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        panOnDrag
        zoomOnScroll={false}
        onNodeClick={(_event, node) => onSelectLayer(node.id)}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={18} size={1} color="rgba(255,255,255,0.08)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
