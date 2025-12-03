import React, { useCallback, useEffect, useState } from "react";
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

/**
 * Flow Editor – Full Page (sin Tailwind)
 * - Paleta | Lienzo (React Flow) | Inspector
 * - Guardar / Validar / Publicar via API
 * - Lienzo vacío por defecto (defaultDraft.nodes = {})
 */

// ---------- Config ----------
const NODE_KINDS = [
  { type: "Start", label: "Start" },
  { type: "Message", label: "Message" },
  { type: "Menu", label: "Menu" },
  { type: "Input", label: "Input" },
  { type: "Condition", label: "If / Condition" },
  { type: "APICall", label: "Web Service" },
  { type: "AssignLead", label: "Asignar Responsable" },
  { type: "End", label: "End" },
];

const defaultDraft = {
  id: "nuevo_flow",
  name: "Nuevo flujo",
  accountId: "wa_acc_01",
  triggers: [],
  nodes: {}, // lienzo vacío
};

// ---------- Utils ----------
function uid(prefix = "node") {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function nodesFromDraft(draft) {
  const nodes = [];
  const edges = [];
  const keys = Object.keys(draft.nodes || {});
  keys.forEach((k, idx) => {
    const type = draft.nodes[k].type;
    const x = 120 + (idx % 4) * 260;
    const y = 120 + Math.floor(idx / 4) * 160;
    nodes.push({ id: k, type: "default", position: { x, y }, data: { label: `${k} (${type})` } });
  });
  keys.forEach((k) => {
    const n = draft.nodes[k];
    if (n.next) edges.push({ id: uid("e"), source: k, target: n.next });
    if (n.routes) {
      Object.entries(n.routes).forEach(([opt, tgt]) => {
        edges.push({ id: uid("e"), source: k, target: tgt, label: opt });
      });
    }
  });
  return { nodes, edges };
}

function applyDraftLabel(nodes, draft) {
  return nodes.map((n) => {
    const t = draft.nodes[n.id]?.type || "?";
    return { ...n, data: { ...n.data, label: `${n.id} (${t})` } };
  });
}

// ---------- Estilos inline ----------
const S = {
  page: { width: '100vw', height: '100vh', overflow: 'hidden', background: '#0b1220', color: '#e8edf7', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Noto Sans, Arial, sans-serif' },
  topbar: {
    height: 56, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '0 16px', borderBottom: '1px solid #1f2a44', background: 'rgba(17,25,40,0.6)', backdropFilter: 'blur(6px)'
  },
  grid: { display: 'grid', gridTemplateColumns: '260px 1fr 340px', height: 'calc(100vh - 56px)' },
  sidebar: { borderRight: '1px solid #1f2a44', height: '100%', display: 'flex', flexDirection: 'column' },
  sidebarHeader: { padding: 16, borderBottom: '1px solid #1f2a44', fontWeight: 600 },
  sidebarBody: { padding: 12 },
  btn: { width: '100%', textAlign: 'left', padding: '8px 12px', borderRadius: 6, border: '1px solid #2b375a', background: 'transparent', color: '#e8edf7', cursor: 'pointer', marginBottom: 8 },
  center: { position: 'relative' },
  flowWrap: { position: 'absolute', inset: 0, width: '100%', height: '100%' }, // altura garantizada
  inspector: { borderLeft: '1px solid #1f2a44', height: '100%', display: 'flex', flexDirection: 'column' },
  cardHead: { padding: 16, borderBottom: '1px solid #1f2a44' },
  cardBody: { padding: 16, overflow: 'auto', flex: 1 },
  cardFoot: { padding: 12, borderTop: '1px solid #1f2a44', background: '#111827' },
  input: { width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #2b375a', background: '#0f172a', color: '#e8edf7' },
  textarea: { width: '100%', padding: 10, borderRadius: 6, border: '1px solid #2b375a', background: '#0f172a', color: '#e8edf7' },
  smallBtn: { padding: '8px 12px', borderRadius: 6, border: '1px solid #2b375a', background: '#1f2937', color: '#e8edf7', cursor: 'pointer' },
  primary: { background: '#2563eb', borderColor: '#2563eb' },
  success: { background: '#16a34a', borderColor: '#16a34a' },
  muted: { opacity: .7, fontSize: 12 }
};

// ---------- Componentes ----------
function Topbar({ draft, setDraft, onSaveDraft, onValidate, onPublish }) {
  return (
    <div style={S.topbar}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ fontSize: 18, fontWeight: 600 }}>Flow Editor</div>
        <div style={{ fontSize: 12, opacity: .7 }}>/ {draft.id}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input style={{ ...S.input, width: 220 }} value={draft.name}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
        <input style={{ ...S.input, width: 140 }} value={draft.accountId}
          onChange={(e) => setDraft((d) => ({ ...d, accountId: e.target.value }))} />
        <button style={S.smallBtn} onClick={onSaveDraft}>Guardar borrador</button>
        <button style={{ ...S.smallBtn, ...S.primary }} onClick={onValidate}>Validar</button>
        <button style={{ ...S.smallBtn, ...S.success }} onClick={onPublish}>Publicar</button>
      </div>
    </div>
  );
}

function Sidebar() {
  const onDragStart = (event, nodeType) => {
    event.dataTransfer.setData("application/reactflow", nodeType);
    event.dataTransfer.effectAllowed = "move";
  };

  return (
    <div style={S.sidebar}>
      <div style={S.sidebarHeader}>Paleta (arrastra al lienzo)</div>
      <div style={S.sidebarBody}>
        {NODE_KINDS.map((k) => (
          <div
            key={k.type}
            draggable
            onDragStart={(e) => onDragStart(e, k.type)}
            style={{
              border: "1px solid #3a4b75",
              borderRadius: 6,
              padding: "6px 10px",
              marginBottom: 6,
              cursor: "grab",
              background: "#111827",
              color: "#fff",
            }}
          >
            {k.label}
          </div>
        ))}
      </div>
      <div style={{ marginTop: "auto", padding: 12, ...S.muted }}>
        Arrastra un bloque al lienzo para crear un nodo.
      </div>
    </div>
  );
}


/** Inspector CORRECTO: usa selectedId + draft + setDraft */
function Inspector({ selectedId, draft, setDraft }) {
  const node = selectedId ? draft.nodes[selectedId] : null;
  const [local, setLocal] = useState(node);
  useEffect(() => setLocal(node), [selectedId, node]);

  const setField = (key, value) => setLocal((p) => ({ ...p, [key]: value }));
  const setPayload = (key, value) =>
    setLocal((p) => ({ ...p, payload: { ...(p?.payload || {}), [key]: value } }));

  const commit = () => {
    if (!selectedId || !local) return;
    setDraft((d) => ({ ...d, nodes: { ...d.nodes, [selectedId]: local } }));
  };

  if (!selectedId) {
    return (
      <div style={{ padding: 16, fontSize: 14, opacity: .8 }}>
        Selecciona un nodo para editar sus propiedades.
      </div>
    );
  }

  return (
    <div style={S.inspector}>
      <div style={S.cardHead}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{selectedId}</div>
        <div style={{ fontSize: 12, opacity: .7 }}>Tipo: {local?.type}</div>
      </div>

      <div style={S.cardBody}>
        {/* Message */}
        {local?.type === "Message" && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Texto</label>
              <textarea rows={5} style={S.textarea}
                value={local?.payload?.text || ""}
                onChange={(e) => setPayload("text", e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Imagen (URL)</label>
              <input style={S.input}
                value={local?.payload?.image || ""}
                onChange={(e) => setPayload("image", e.target.value)} />
            </div>
          </div>
        )}

        {/* Input */}
        {local?.type === "Input" && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Pregunta (ask)</label>
              <input style={S.input} value={local?.payload?.ask || ""}
                onChange={(e) => setPayload("ask", e.target.value)} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Validate mode</label>
                <select style={S.input}
                  value={local?.payload?.validate?.mode || "regex"}
                  onChange={(e) => setPayload("validate", { ...(local?.payload?.validate || {}), mode: e.target.value })}>
                  <option value="regex">regex</option>
                  <option value="contains">contains</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Validate value</label>
                <input style={S.input} value={local?.payload?.validate?.value || ""}
                  onChange={(e) => setPayload("validate", { ...(local?.payload?.validate || {}), value: e.target.value })} />
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Reprompt</label>
              <input style={S.input} value={local?.payload?.reprompt || ""}
                onChange={(e) => setPayload("reprompt", e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Guardar como (saveAs)</label>
              <input style={S.input} value={local?.saveAs || ""}
                onChange={(e) => setField("saveAs", e.target.value)} />
            </div>
          </div>
        )}

        {/* Menu */}
        {local?.type === "Menu" && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Texto del menú</label>
              <textarea rows={4} style={S.textarea}
                value={local?.payload?.text || ""}
                onChange={(e) => setPayload("text", e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Opciones</label>
              <MenuOptionsEditor
                value={local?.payload?.options || []}
                onChange={(opts) => setPayload("options", opts)}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Reprompt</label>
              <input style={S.input} value={local?.payload?.reprompt || ""}
                onChange={(e) => setPayload("reprompt", e.target.value)} />
            </div>
          </div>
        )}

        {/* Condition (IF) */}
        {local?.type === "Condition" && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Variable</label>
              <input style={S.input} value={local?.payload?.variable || ""}
                onChange={(e) => setPayload("variable", e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Comparar con (valor)</label>
              <input style={S.input} value={local?.payload?.value || ""}
                onChange={(e) => setPayload("value", e.target.value)} />
            </div>
            <div style={{ ...S.muted }}>
              * Conecta este bloque a 2 nodos y edita los labels de los edges manualmente (“true” / “false”) en versiones posteriores.
            </div>
          </div>
        )}

        {/* APICall */}
        {local?.type === "APICall" && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>URL</label>
              <input style={S.input} value={local?.payload?.url || ""}
                onChange={(e) => setPayload("url", e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Método</label>
              <select style={S.input}
                value={local?.payload?.method || "GET"}
                onChange={(e) => setPayload("method", e.target.value)}>
                <option>GET</option>
                <option>POST</option>
                <option>PUT</option>
                <option>PATCH</option>
                <option>DELETE</option>
              </select>
            </div>
          </div>
        )}

        {/* AssignLead */}
        {local?.type === "AssignLead" && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>ID Responsable</label>
              <input style={S.input} value={local?.payload?.assignee || ""}
                onChange={(e) => setPayload("assignee", e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Mensaje a enviar</label>
              <textarea rows={3} style={S.textarea}
                value={local?.payload?.message || ""}
                onChange={(e) => setPayload("message", e.target.value)} />
            </div>
            <div style={S.muted}>* El mensaje puede incluir texto e imagen (usa el nodo Message previo si necesitas enviar imagen al cliente).</div>
          </div>
        )}

        {/* Campo NEXT para cualquiera que lo use */}
        {local && (
          <div style={{ marginTop: 12 }}>
            <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>Siguiente nodo (next)</label>
            <input style={S.input} value={local?.next || ""} onChange={(e) => setField("next", e.target.value)} />
          </div>
        )}
      </div>

      <div style={S.cardFoot}>
        <button style={{ ...S.smallBtn, ...S.primary }} onClick={commit}>Guardar cambios</button>
      </div>
    </div>
  );
}

// ---------- Página principal ----------
export default function FlowEditorPage() {
  const [draft, setDraft] = useState(defaultDraft);
  const [{ nodes, edges }, setGraph] = useState(() => nodesFromDraft(defaultDraft));
  const [selectedId, setSelectedId] = useState(null);
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState(nodes);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState(edges);

  // Re-renderiza grafo cuando cambia el draft
  useEffect(() => {
    const g = nodesFromDraft(draft);
    setGraph(g);
    setRfNodes(applyDraftLabel(g.nodes, draft));
    setRfEdges(g.edges);
  }, [draft, setRfEdges, setRfNodes]);

  const onConnect = useCallback((params) => setRfEdges((eds) => addEdge(params, eds)), [setRfEdges]);
  const onNodeClick = (_e, node) => setSelectedId(node.id);

  const addNode = (type) => {
    const idBase = type.toLowerCase().replace(/[^a-z]/g, "");
    let newId = idBase;
    let i = 1;
    while (draft.nodes[newId]) newId = `${idBase}_${i++}`;
    const patch = { ...draft.nodes };

    if (type === "Start") patch[newId] = { type: "Start", next: "end" };
    else if (type === "Message") patch[newId] = { type: "Message", payload: { text: "Texto…" }, next: "end" };
    else if (type === "Menu") patch[newId] = { type: "Menu", payload: { text: "Menú…", options: [{ id: "op1", title: "Opción 1", matchers: [{ mode: "number" }] }] }, routes: { op1: "end" }, fallback: newId };
    else if (type === "Input") patch[newId] = { type: "Input", payload: { ask: "Escribe…", validate: { mode: "regex", value: ".+" } }, saveAs: "campo", next: "end" };
    else if (type === "Condition") patch[newId] = { type: "Condition", payload: { variable: "vars.producto", value: "premium" }, routes: { true: "end", false: "end" } };
    else if (type === "APICall") patch[newId] = { type: "APICall", payload: { url: "https://api.example.com", method: "GET" }, next: "end" };
    else if (type === "AssignLead") patch[newId] = { type: "AssignLead", payload: { assignee: "user_1", message: "Nuevo lead asignado" }, next: "end" };
    else if (type === "End") patch[newId] = { type: "End" };

    setDraft((d) => ({ ...d, nodes: patch }));
  };

  // Base del API (ajústala si vas detrás de proxy)
  const apiBase = "";

  const saveDraft = async () => {
    const res = await fetch(`${apiBase}/flows/${draft.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    const j = await res.json();
    alert(j.ok ? "Borrador guardado" : `Error: ${j.error || ""}`);
  };

  const validateDraft = async () => {
    const res = await fetch(`${apiBase}/flows/${draft.id}/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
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
      <Topbar draft={draft} setDraft={setDraft} onSaveDraft={saveDraft} onValidate={validateDraft} onPublish={publishDraft} />
      <div style={S.grid}>
        <Sidebar onAdd={addNode} />
        <div style={S.center}>
          <div style={S.flowWrap}>
            <ReactFlowProvider>
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={onNodeClick}
                onDrop={(event) => {
                  event.preventDefault();
                  const type = event.dataTransfer.getData("application/reactflow");
                  if (!type) return;
                  const position = { x: event.clientX - 400, y: event.clientY - 100 };
                  const id = `${type}_${Math.random().toString(36).slice(2, 6)}`;
                  const newNode = { id, type: "default", position, data: { label: `${type}` } };
                  setRfNodes((nds) => nds.concat(newNode));

                  // opcional: crea también el nodo en el draft
                  setDraft((d) => ({
                    ...d,
                    nodes: { ...d.nodes, [id]: { type, payload: {}, next: null } },
                  }));
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                }}
                fitView
              >
                <MiniMap pannable zoomable />
                <Controls />
                <Background />
              </ReactFlow>
            </ReactFlowProvider>
          </div>
        </div>
        <div style={S.inspector}>
          <Inspector selectedId={selectedId} draft={draft} setDraft={setDraft} />
        </div>
      </div>
    </div>
  );
}
