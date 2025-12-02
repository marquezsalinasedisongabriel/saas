import { useNavigate } from "react-router-dom";

export default function ModeSelect(){
  const nav = useNavigate();
  return (
    <div className="page-title" style={{marginBottom:16}}>
      Elige un modo de envío
      <div className="row" style={{gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))", marginTop:16}}>
        <section className="card section">
          <h3 style={{marginTop:0}}>WhatsApp Web</h3>
          <p style={{color:"var(--muted)"}}>Conexión por QR, ideal para envíos desde tu línea personal.</p>
          <button className="btn btn-primary" onClick={()=>nav("/dashboard-web")}>Abrir Dashboard Web</button>
        </section>
        <section className="card section">
          <h3 style={{marginTop:0}}>WhatsApp API</h3>
          <p style={{color:"var(--muted)"}}>Cloud API oficial de Meta. Requiere token, número habilitado y plantillas aprobadas.</p>
          <button className="btn btn-primary" onClick={()=>nav("/dashboard-api")}>Abrir Dashboard API</button>
        </section>
      </div>
    </div>
  );
}
