import React, { useMemo, useState } from "react";
import { FS } from "../../flowStyles.js";
import { OPS, buildExpr, DEFAULT_LEAD_VARS, DEFAULT_CONTACT_VARS } from "./common.js";

export default function ConditionNodeInspector({
  data = {},
  onChange,
  leadVars = DEFAULT_LEAD_VARS,
  contactVars = DEFAULT_CONTACT_VARS,
}) {
  const [condVarSel, setCondVarSel] = useState("");

  const variable  = data.variable  || "";
  const operator  = data.operator  || "==";
  const value     = data.value     ?? "";
  const valueType = data.valueType || "auto";

  const exprPreview = useMemo(
    () => buildExpr(variable, operator, value, valueType),
    [variable, operator, value, valueType]
  );

  const upd = (patch) => {
    const next = { ...data, ...patch };
    next.expr = buildExpr(next.variable || "", next.operator || "==", next.value ?? "", next.valueType || "auto");
    onChange(next);
  };

  return (
    <div style={FS.card}>
      <h4>Condición (IF)</h4>

      <label>Variable (lead/contact/custom):</label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
        <input
          style={FS.input}
          value={variable}
          onChange={(e) => upd({ variable: e.target.value })}
          placeholder="p.ej. lead.tags"
        />
        <select style={FS.input} value={condVarSel} onChange={(e) => setCondVarSel(e.target.value)}>
          <option value="" disabled>Variables…</option>
          <optgroup label="Lead">
            {leadVars.map((v) => <option key={v} value={v}>{v}</option>)}
          </optgroup>
          <optgroup label="Contacto">
            {contactVars.map((v) => <option key={v} value={v}>{v}</option>)}
          </optgroup>
        </select>
      </div>
      <div style={{ marginTop: 8 }}>
        <button
          type="button"
          style={{ ...FS.input, cursor: "pointer" }}
          onClick={() => {
            if (!condVarSel) return;
            upd({ variable: condVarSel });
            setCondVarSel("");
          }}
        >
          Usar selección
        </button>
      </div>

      <label style={{ marginTop: 12 }}>Operador:</label>
      <select style={FS.input} value={operator} onChange={(e) => upd({ operator: e.target.value })}>
        {OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 140px", gap: 8, marginTop: 8 }}>
        <div>
          <label>Valor:</label>
          <input
            style={FS.input}
            value={value}
            onChange={(e) => upd({ value: e.target.value })}
            placeholder={operator === "in" ? "a, b, c" : "valor a comparar"}
          />
        </div>
        <div>
          <label>Tipo:</label>
          <select style={FS.input} value={valueType} onChange={(e) => upd({ valueType: e.target.value })}>
            <option value="auto">auto</option>
            <option value="text">texto</option>
            <option value="number">número</option>
            <option value="bool">booleano</option>
            <option value="list">lista</option>
          </select>
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <label>Expresión generada:</label>
        <pre
          style={{
            background: "#0b1220",
            border: "1px solid #2b375a",
            borderRadius: 6,
            padding: 8,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            fontSize: 12,
          }}
        >
          {exprPreview || "—"}
        </pre>
      </div>
    </div>
  );
}
