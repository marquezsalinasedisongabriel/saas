import React, { useCallback, useEffect, useMemo, useState } from "react";
import ReactFlow, {
  addEdge,
  Background,
  Controls,
  MiniMap,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
} from "reactflow";
import "reactflow/dist/style.css";

import Palette from "../ui/Palette.jsx";
import Inspector from "../ui/Inspector.jsx";
import { FS } from "../ui/flowStyles.js";
import { defaultDraft } from "../ui/flowConfig.js";

export default function FlowEditorPage() {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(defaultDraft);

  // Inspector flotante
  const [inspectorOpen, setInspectorOpen] = useState(false);
  useEffect(() => {
    // Abre el inspector cuando hay selección
    setInspectorOpen(!!selected);
  }, [selected]);

  const onConnect = useCallback(
    (params) => setEdges((eds) => addEdge({ ...params, animated: true, type: "smoothstep" }, eds)),
    []
  );

  const onDrop = useCallback((event) => {
    event.preventDefault();
    const type = event.dataTransfer.getData("application/reactflow");
    if (!type) return;
    const wrapper = event.currentTarget.getBoundingClientRect();
    const position = { x: event.clientX - wrapper.left - 80, y: event.clientY - wrapper.top - 20 };
    const id = `${type}_${Math.random().toString(36).slice(2, 7)}`;
    const newNode = { id, type: "default", position, data: { label: type, nodeType: type, text: "", image: "" } };
    setNodes((nds) => nds.concat(newNode));
    setDraft((d) => ({ ...d, nodes: { ...d.nodes, [id]: { type, payload: {}, next: null } } }));
  }, []);

  const onDragOver = useCallback((event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const onNodeClick = (_e, node) => setSelected(node);

  return (
    <div style={FS.wrap}>
      <div style={FS.grid2}> {/* paleta + canvas (2 columnas) */}
        <Palette />
        <div style={FS.canvas}>
          <ReactFlowProvider>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onDrop={onDrop}
              onDragOver={onDragOver}
              onNodeClick={onNodeClick}
              fitView
              proOptions={{ hideAttribution: true }}
            >
              <MiniMap pannable zoomable />
              <Controls />
              <Background />
            </ReactFlow>
          </ReactFlowProvider>
        </div>
      </div>

      {/* Inspector flotante */}
      <div
        style={{
          ...FS.inspectorOverlay,
          pointerEvents: inspectorOpen ? "auto" : "none",
          opacity: inspectorOpen ? 1 : 0,
        }}
        onClick={() => setInspectorOpen(false)}
      />
      <aside
        style={{
          ...FS.inspectorPanel,
          transform: inspectorOpen ? "translateX(0)" : "translateX(100%)",
        }}
        aria-hidden={!inspectorOpen}
      >
        <div style={FS.inspectorHeader}>
          <strong style={{ fontSize: 14 }}>Propiedades</strong>
          <button style={FS.inspectorCloseBtn} onClick={() => setInspectorOpen(false)} aria-label="Cerrar inspector">
            ×
          </button>
        </div>
        <div style={{ flex: 1, overflow: "auto" }}>

          <Inspector
            selected={selected}
            onUpdate={(node) => {
              setNodes((nds) => nds.map((n) => (n.id === node.id ? node : n)));
              setDraft((d) => ({
                ...d,
                nodes: { ...d.nodes, [node.id]: { type: node.data.label, payload: node.data, next: null } },
              }));
              setSelected(node);
            }}
            leadVars={["lead.id", "lead.fullName", "lead.stage", "lead.custom.xxx"]}
            contactVars={["contact.id", "contact.whatsapp", "contact.custom.birthday"]}
          />
        </div>
      </aside>
    </div>
  );
}
