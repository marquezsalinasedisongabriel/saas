import React, { useCallback, useMemo, useState } from "react";
const [edges, setEdges, onEdgesChange] = useEdgesState([]);
const [selected, setSelected] = useState(null);
const [draft, setDraft] = useState(defaultDraft);


const onConnect = useCallback((params) => setEdges((eds) => addEdge({ ...params, animated: true, type: "smoothstep" }, eds)), []);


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


const onDragOver = useCallback((event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }, []);
const onNodeClick = (_e, node) => setSelected(node);


const apiBase = ""; // <-- coloca tu baseURL si vas a persistir
const saveDraft = async () => {
  const res = await fetch(`${apiBase}/flows/${draft.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
  const j = await res.json();
  alert(j.ok ? "Borrador guardado" : `Error: ${j.error || ""}`);
};
const validateDraft = async () => {
  const res = await fetch(`${apiBase}/flows/${draft.id}/validate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
  const j = await res.json();
  alert(j.ok ? "Validación OK" : "Errores: " + JSON.stringify(j.issues || j.error));
};
const publishDraft = async () => {
  const res = await fetch(`${apiBase}/flows/${draft.id}/publish`, { method: "POST" });
  const j = await res.json();
  alert(j.ok ? `Publicado versión ${j.version}` : `Error: ${j.error || ""}`);
};


return (
  <div style={S.page}>
    <Topbar draft={draft} setDraft={setDraft} onSaveDraft={saveDraft} onValidate={validateDraft} onPublish={publishDraft} onToggleSidebar={() => { /* opcional: manejar colapso global */ }} />
    <div style={S.grid}>
      {/* SIEMPRE IZQUIERDA */}
      <Sidebar />
      <div style={{ position: "relative", background: "#0b1220" }}>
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
          >
            <MiniMap pannable zoomable />
            <Controls />
            <Background />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
      <div style={S.inspectorWrap}>
        <Inspector
          selected={selected}
          onUpdate={(node) => {
            setNodes((nds) => nds.map((n) => (n.id === node.id ? node : n)));
            setDraft((d) => ({ ...d, nodes: { ...d.nodes, [node.id]: { type: node.data.label, payload: node.data, next: null } } }));
            setSelected(node);
          }}
        />
      </div>
    </div>
  </div>
);
