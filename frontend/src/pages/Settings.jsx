import { useEffect, useState } from "react";

import { QRCodeCanvas as QRCode } from "qrcode.react";

import api from "../auth/api";

export default function Settings() {
  const [connected, setConnected] = useState(false);
  const [qr, setQr] = useState('');
  useEffect(() => {
    const t = setInterval(async () => {
      const { data } = await api.get('/get-qr', { headers: { 'Cache-Control': 'no-cache' } });
      setQr(data.qr || '');
    }, 2500);
    return () => clearInterval(t);
  }, []);

  const resetSession = async () => {
    if (!window.confirm("Esto cerrará la sesión y pedirá nuevo QR. ¿Continuar?")) return;
    try {
      await api.post("/session/reset");
      alert("Sesión reiniciada. Ve a 'Dashboard' > Conectar WhatsApp y escanea con el otro celular.");
    } catch (e) {
      alert(e?.response?.data?.error || "No se pudo resetear la sesión.");
    }
  };

  const forceConnect = async () => { await api.post("/connect").catch(() => { }); };

  return (
    <>
      <div className="page-title">Ajustes</div>

      <section className="card section" style={{ maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Sesión de WhatsApp</h3>

        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12 }}>
          <span style={{
            display: "inline-block", width: 12, height: 12, borderRadius: "50%",
            background: connected ? "#22c55e" : "#ef4444", border: "2px solid #0f172a"
          }} />
          <div style={{ opacity: .85 }}>{connected ? "Conectado" : "Desconectado"}</div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="btn btn-warn" onClick={resetSession}>Cambiar de celular (reset)</button>
          <button className="btn btn-muted" onClick={forceConnect}>Forzar reconexión</button>
        </div>

        {!connected && qr && (
          <div style={{ marginTop: 20, textAlign: "center" }}>
            <div style={{ marginBottom: 10, color: "var(--muted)" }}>Escanea este QR</div>
            <QRCode value={qr} size={220} />
          </div>
        )}
      </section>

      <section className="card section" style={{ maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Marca</h3>
        <label>
          Logo (URL) <input className="input" placeholder="https://tusitio.com/logo.png" />
        </label>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>Puedes implementar guardado real si lo necesitas.</div>
      </section>
    </>
  );
}
