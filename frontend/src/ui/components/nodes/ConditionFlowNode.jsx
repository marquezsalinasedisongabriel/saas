import React from "react";
import { Handle, Position } from "reactflow";

export default function ConditionFlowNode({ data }) {
  const descr = data?.variable
    ? `${data.variable} ${data.operator || "=="} ${data.value ?? ""}`
    : "Configura la condición en el Inspector";

  return (
    <div style={{
      minWidth: 160, maxWidth: 240,
      background: "#0f172a", color: "#e8edf7",
      border: "1px solid #2b375a", borderRadius: 10, padding: 10
    }}>
      <Handle type="target" position={Position.Top} id="in" style={{ background: "#94a3b8" }} />
      <div style={{ fontWeight: 600, marginBottom: 6 }}>🧪 IF</div>
      <div style={{ fontSize: 12, opacity: .85 }}>{descr}</div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 11 }}>
        <span>✅ true</span><span>❌ false</span>
      </div>
      <Handle type="source" position={Position.Bottom} id="true"  style={{ left: 24,  background: "#16a34a" }} />
      <Handle type="source" position={Position.Bottom} id="false" style={{ right: 24, background: "#dc2626" }} />
    </div>
  );
}
