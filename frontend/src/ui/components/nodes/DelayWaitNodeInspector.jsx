import React, { useMemo } from "react";
import { FS } from "../../flowStyles.js";

export default function DelayWaitNodeInspector({ data = {}, onChange }) {
  const mode = data.mode || "seconds"; // seconds | minutes | hours | until
  const amount = data.amount ?? 10;     // para seconds/minutes/hours
  const until = data.until || "";       // ISO local para datetime-local
  const jitter = data.jitter ?? 0;      // % opcional 0..100

  const upd = (patch) => onChange({ ...data, ...patch });

  const preview = useMemo(() => {
    if (mode === "until") {
      const ts = until ? new Date(until).toISOString() : "—";
      return `Esperar hasta ${ts}`;
    }
    const ms = mode === "seconds" ? amount * 1000
      : mode === "minutes" ? amount * 60_000
      : amount * 3_600_000;
    const j = jitter ? ` (±${jitter}% jitter)` : "";
    return `Esperar ${amount} ${mode} → ~${ms} ms${j}`;
  }, [mode, amount, until, jitter]);

  return (
    <div style={FS.card}>
      <h4>Delay / Wait</h4>

      <label>Modo:</label>
      <select style={FS.input} value={mode} onChange={(e) => upd({ mode: e.target.value })}>
        <option value="seconds">Segundos</option>
        <option value="minutes">Minutos</option>
        <option value="hours">Horas</option>
        <option value="until">Hasta fecha/hora</option>
      </select>

      {mode !== "until" ? (
        <>
          <label style={{ marginTop: 8 }}>Cantidad:</label>
          <input
            type="number"
            min={0}
            style={FS.input}
            value={amount}
            onChange={(e) => upd({ amount: Number(e.target.value || 0) })}
          />
        </>
      ) : (
        <>
          <label style={{ marginTop: 8 }}>Hasta (fecha/hora):</label>
          <input
            type="datetime-local"
            style={FS.input}
            value={until}
            onChange={(e) => upd({ until: e.target.value })}
          />
        </>
      )}

      <label style={{ marginTop: 8 }}>Jitter (%)</label>
      <input
        type="number"
        min={0}
        max={100}
        style={FS.input}
        value={jitter}
        onChange={(e) => upd({ jitter: Math.max(0, Math.min(100, Number(e.target.value || 0))) })}
        placeholder="0"
      />

      <div style={{ marginTop: 12 }}>
        <label>Preview:</label>
        <pre style={{ background: "#0b1220", border: "1px solid #2b375a", borderRadius: 6, padding: 8, fontSize: 12 }}>
          {preview}
        </pre>
      </div>
    </div>
  );
}
