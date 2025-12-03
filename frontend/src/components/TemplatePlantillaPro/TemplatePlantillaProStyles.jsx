// src/components/TemplatePlantillaPro/TemplatePlantillaProStyles.jsx
export default function TemplatePlantillaProStyles() {
  return (
    <style>{`
      .tplp-overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:60}
      .tplp-modal{width:min(1100px,100%);max-height:90vh;overflow:auto;background:#0b1220;border:1px solid #26334f;border-radius:16px;box-shadow:0 18px 60px rgba(0,0,0,.45);padding:0}
      .tplp-head{position:sticky;top:0;background:#0e1629;border-bottom:1px solid #1f2a44;padding:12px 16px;display:flex;align-items:center;gap:12px;z-index:1}
      .tplp-head .input{height:36px}
      .tplp-title{font-weight:600}
      .tplp-actions{margin-left:auto;display:flex;gap:8px}
      .hint{font-size:11px;color:var(--muted)}
      .wa-strike{text-decoration:line-through;opacity:.9}
      .wa-var{background:#FDE68A;color:#111827;padding:0 4px;border-radius:4px}
      .wa-mono{background:#111827;color:#E5E7EB;border-radius:8px;padding:8px 10px;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
      .tabs{display:flex;gap:6px;border-bottom:1px solid #1f2a44;margin:10px 16px 0;flex-wrap:wrap}
      .tab{font-size:12px;padding:8px 10px;border:1px solid #26334f;border-bottom:0;border-radius:8px 8px 0 0;background:#0e1629;color:#e5e7eb;cursor:pointer;opacity:.85}
      .tab.active{background:#162036;color:#fff;opacity:1}
      .panel{padding:12px 16px 16px}
      .gridLL{display:grid;grid-template-columns:1fr;gap:14px}
      @media (min-width: 1100px){ .gridLL{grid-template-columns: minmax(360px, 480px) 1fr;} }

      .phone{width:360px;max-width:100%;border-radius:28px;padding:12px;background:#0b141a;border:1px solid #111827;box-shadow:0 12px 30px rgba(0,0,0,.35)}
      .phone-screen{border-radius:20px;overflow:hidden;background:#0b141a;border:1px solid #1f2937}
      .phone-header{height:48px;background:#202c33;color:#e5e7eb;display:flex;align-items:center;gap:10px;padding:0 12px;border-bottom:1px solid #1f2937;font-size:14px}
      .phone-avatar{width:28px;height:28px;border-radius:50%;background:#2a3942}
      .phone-chat{position:relative;padding:12px;min-height:220px;background:radial-gradient(circle at 20% 20%, rgba(255,255,255,0.03) 0 10%, transparent 11%) 0 0/24px 24px,#0b141a}
      .bubble-row{display:flex;justify-content:flex-end;margin:6px 0;padding-left:46px}
      .bubble{display:inline-block;max-width:80%;background:#DCF8C6;color:#111827;border-radius:10px 10px 2px 10px;padding:10px 12px;line-height:1.35;word-break:break-word;box-shadow:0 1px 1px rgba(0,0,0,.25);position:relative}
      .bubble:after{content:"";position:absolute;right:-4px;bottom:0;border-width:6px 0 0 6px;border-style:solid;border-color:transparent transparent transparent #DCF8C6;filter:drop-shadow(0 1px 0 rgba(0,0,0,.15))}
      .bubble-meta{font-size:11px;opacity:.6;margin-top:6px;text-align:right}

      .mail{background:#0B1220;border:1px solid #25304a;border-radius:14px;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,.25)}
      .mail-head{background:#0E1526;border-bottom:1px solid #1E2B44;padding:12px 14px}
      .mail-row{display:flex;gap:10px;align-items:center;font-size:13px;color:#D1D5DB}
      .mail-dot{width:8px;height:8px;border-radius:50%;background:#6EE7B7}
      .mail-body{padding:14px;background:linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0));color:#E5E7EB}
      .mail-subject{font-weight:700;font-size:15px;margin-bottom:8px}

      .field{display:flex;flex-direction:column;gap:6px}
      .label{font-size:12px;color:#9fb0d1}
      .input, .textarea{width:100%;background:#0e1629;color:#e5e7eb;border:1px solid #2a3b5f;border-radius:10px;padding:10px 12px;outline:none}
      .textarea{min-height:120px;resize:vertical}
      .switch{display:flex;align-items:center;gap:8px;font-size:13px}
    `}</style>
  );
}
