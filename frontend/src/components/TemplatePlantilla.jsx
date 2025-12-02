import { useEffect, useMemo, useRef, useState } from "react";
import EmojiPicker from "emoji-picker-react";
import TemplateEditor from "./TemplateEditor"; // 👈 asegura la ruta correcta

/**
 * TemplatePlantilla_v2 — Layout mejorado
 * - Formulario arriba (contenido WA + email)
 * - Grid de previsualizaciones abajo (WA / Email) con buen ajuste
 * - Control de zoom para que TODO quepa en pantallas pequeñas
 * - Estilos más sobrios y consistentes con temas oscuros
 */
export default function TemplatePlantilla({
  template = "",
  setTemplate = () => {},
  columns = [],
  compact = false,

  // Email opcional
  sendEmail = false,
  setSendEmail = () => {},
  templateEmailSubject = "",
  setTemplateEmailSubject = () => {},
  templateEmailBody = "",
  setTemplateEmailBody = () => {},
}) {
  const [showEmoji, setShowEmoji] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [preview, setPreview] = useState("");
  const [zoom, setZoom] = useState(1); // 0.8 - 1.2
  const taRef = useRef(null);
  const popRef = useRef(null);

  const insertAtCursor = (txt) => {
    const el = taRef.current;
    const base = String(template ?? "");
    if (!el) { setTemplate(base + txt); return; }
    const start = el.selectionStart ?? base.length;
    const end = el.selectionEnd ?? base.length;
    const before = base.slice(0, start);
    const after = base.slice(end);
    const next = before + txt + after;
    setTemplate(next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + txt.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  const wrap = (left, right) => {
    const el = taRef.current;
    const base = String(template ?? "");
    if (!el) { setTemplate(left + right + base); return; }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const sel = base.slice(start, end);
    const before = base.slice(0, start);
    const after = base.slice(end);
    const next = sel ? before + left + sel + right + after : before + left + right + after;
    setTemplate(next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = sel ? start + left.length + sel.length + right.length : start + left.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  const onBold = () => wrap("*", "*");
  const onItalic = () => wrap("_", "_");
  const onStrike = () => wrap("~", "~");
  const onMono = () => {
    const el = taRef.current;
    const base = String(template ?? "");
    if (!el) { setTemplate("```\n" + base + "\n```"); return; }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const sel = base.slice(start, end) || "texto";
    const before = base.slice(0, start);
    const after = base.slice(end);
    const next = `${before}\n\`\`\`\n${sel}\n\`\`\`\n${after}`;
    setTemplate(next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = (before + "\n```\n" + sel + "\n```\n").length;
      el?.setSelectionRange(pos, pos);
    });
  };

  // Cerrar popover de emoji fuera de foco
  useEffect(() => {
    const onClick = (e) => {
      if (!showEmoji) return;
      if (popRef.current && !popRef.current.contains(e.target)) setShowEmoji(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [showEmoji]);

  // Parser WA
  useEffect(() => {
    const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const placeholders = [];
    const hold = (html) => { const key = `__CODE_BLOCK_${placeholders.length}__`; placeholders.push({ key, html }); return key; };

    let txt = esc(template ?? "");
    txt = txt.replace(/```([\s\S]*?)```/g, (_, c) => hold(`<pre class=\"wa-mono\">${c}</pre>`));
    txt = txt.replace(/\*(.+?)\*/g, "<strong>$1</strong>");
    txt = txt.replace(/_(.+?)_/g, "<em>$1</em>");
    txt = txt.replace(/~(.+?)~/g, "<span class='wa-strike'>$1</span>");
    txt = txt.replace(/\{([a-zA-Z0-9_\-]+)\}/g, "<span class='wa-var'>{$1}</span>");
    txt = txt.replace(/\n/g, "<br/>");
    for (const ph of placeholders) txt = txt.replace(ph.key, ph.html);
    setPreview(txt);
  }, [template]);

  const varChips = useMemo(() => (columns || []).filter(Boolean).slice(0, 24), [columns]);

  return (
    <section className="card section !p-4 md:!p-6">
      <style>{`
        .wa-strike { text-decoration: line-through; opacity:.9; }
        .wa-var { background:#FDE68A; color:#111827; padding:0 4px; border-radius:4px; }
        .wa-mono { background:#111827; color:#E5E7EB; border-radius:8px; padding:8px 10px; white-space:pre-wrap; font-family: ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
        .hint { font-size:11px; color: var(--muted); }
        /* Phone */
        .phone { width: 360px; max-width: 100%; border-radius: 28px; padding: 12px; background: #0b141a; border: 1px solid #111827; box-shadow: 0 12px 30px rgba(0,0,0,.35); }
        .phone-screen { border-radius: 20px; overflow: hidden; background: #0b141a; border: 1px solid #1f2937; }
        .phone-header { height: 48px; background: #202c33; color: #e5e7eb; display:flex; align-items:center; gap:10px; padding: 0 12px; border-bottom: 1px solid #1f2937; font-size: 14px; }
        .phone-avatar { width:28px; height:28px; border-radius:50%; background:#2a3942; }
        .phone-chat { position: relative; padding: 12px; min-height: 220px; background: radial-gradient(circle at 20% 20%, rgba(255,255,255,0.03) 0 10%, transparent 11%) 0 0/24px 24px, #0b141a; }
        .bubble-row { display:flex; justify-content:flex-end; margin: 6px 0; padding-left: 46px; }
        .bubble { display:inline-block; max-width: 80%; background:#DCF8C6; color:#111827; border-radius: 10px 10px 2px 10px; padding:10px 12px; line-height:1.35; word-break: break-word; box-shadow: 0 1px 1px rgba(0,0,0,.25); position: relative; }
        .bubble:after { content:""; position:absolute; right:-4px; bottom:0; border-width:6px 0 0 6px; border-style: solid; border-color: transparent transparent transparent #DCF8C6; filter: drop-shadow(0 1px 0 rgba(0,0,0,.15)); }
        .bubble-meta { font-size: 11px; opacity: .6; margin-top: 6px; text-align: right; }
        /* Email skin */
        .mail { background:#0B1220; border:1px solid #25304a; border-radius:14px; overflow:hidden; box-shadow: 0 8px 24px rgba(0,0,0,.25); }
        .mail-head { background:#0E1526; border-bottom:1px solid #1E2B44; padding:12px 14px; }
        .mail-row { display:flex; gap:10px; align-items:center; font-size:13px; color:#D1D5DB; }
        .mail-dot { width:8px; height:8px; border-radius:50%; background:#6EE7B7; }
        .mail-body { padding:14px; background:linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0)); color:#E5E7EB; }
        .mail-subject { font-weight:700; font-size:15px; margin-bottom:8px; }
      `}</style>

      {/* HEADER */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="m-0 text-base md:text-lg font-semibold">2. Plantillas</h3>
        <button className="btn btn-muted" onClick={() => setShowHelp(v=>!v)}>{showHelp?"Ocultar ayuda":"Ayuda de formato"}</button>
      </div>
      {showHelp && (
        <div className="rounded-lg border border-slate-700 bg-slate-900/70 text-slate-100 text-sm p-3 mb-3">
          <div><b>*negrita*</b> · <i>_itálica_</i> · <span className="wa-strike">~tachado~</span> · <code>```bloque```</code></div>
          <div>Variables: <code>{`{columna}`}</code> (ej.: <b>{"{nombre}"}</b>)</div>
        </div>
      )}

      {/* FORMULARIO ARRIBA */}
      <div className="grid grid-cols-1 gap-4">
        {/* Contenido WhatsApp */}
        <div className="space-y-2">
          <label className="text-xs text-slate-400">Contenido (WhatsApp)</label>
          <textarea
            ref={taRef}
            className="input min-h-[140px]"
            rows={7}
            value={template ?? ""}
            onChange={(e) => setTemplate(e.target.value)}
            placeholder="Ej: *Hola* {nombre}, tu pedido llega el {fecha} 🚚"
          />
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative" ref={popRef}>
              <button type="button" className="btn btn-muted" onClick={() => setShowEmoji(v=>!v)}>🙂 Emoji</button>
              {showEmoji && (
                <div className="absolute z-50 mt-2 shadow-2xl rounded-xl overflow-hidden border border-slate-700">
                  <EmojiPicker theme="dark" onEmojiClick={(e)=>{insertAtCursor(e.emoji); setShowEmoji(false);}} />
                </div>
              )}
            </div>
            <button type="button" className="btn btn-muted" onClick={onBold}><b>B</b></button>
            <button type="button" className="btn btn-muted" onClick={onItalic}><i>I</i></button>
            <button type="button" className="btn btn-muted" onClick={onStrike}><span className="line-through">S</span></button>
            <button type="button" className="btn btn-muted" onClick={onMono}><code>Mono</code></button>
          </div>

          {/* Chips variables */}
          {varChips.length>0 && (
            <div className="flex flex-wrap gap-2">
              {varChips.map(c => (
                <button key={c} type="button" className="px-2.5 py-1 rounded-full text-xs border border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700" onClick={() => insertAtCursor(`{${c}}`)}>
                  {`{${c}}`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Email opcional */}
        <div className="card section p-4">
          <div className="flex items-center justify-between gap-3">
            <h4 className="m-0 text-sm font-semibold">Email (opcional)</h4>
            <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={!!sendEmail} onChange={(e)=>setSendEmail?.(e.target.checked)} />Enviar también por email</label>
          </div>
          {sendEmail && (
            <div className="mt-3 grid grid-cols-1 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Asunto del email</label>
                <input className="input w-full" value={templateEmailSubject} onChange={(e)=>setTemplateEmailSubject?.(e.target.value)} placeholder="Ej.: Promo para {nombre}" />
              </div>
              <div>
                <div className="text-xs text-slate-400 mb-1">Cuerpo del email (acepta HTML o texto). Puedes usar las mismas llaves de columnas del Excel.</div>
                <TemplateEditor
                  template={templateEmailBody}
                  setTemplate={setTemplateEmailBody}
                  columns={columns}
                  compact
                  showEmail
                  emailSubject={templateEmailSubject}
                  emailBody={templateEmailBody}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* CONTROLES DE VISTA */}
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="hint">Previsualización</span>
        <div className="flex items-center gap-2 text-xs">
          <span>Zoom</span>
          <input type="range" min={0.8} max={1.2} step={0.05} value={zoom} onChange={(e)=>setZoom(parseFloat(e.target.value))} />
          <span className="w-10 text-right">{Math.round(zoom*100)}%</span>
        </div>
      </div>

      {/* GRID DE PREVIEWS ABAJO */}
      <div className={`${compact?"gap-3":"gap-4"} mt-2 grid grid-cols-1 xl:grid-cols-2`}>
        {/* PREVIEW WA */}
        <div className="space-y-2">
          <label className="text-xs text-slate-400">Vista previa (WhatsApp)</label>
          <div className="flex justify-center xl:justify-start">
            <div style={{ transform:`scale(${zoom})`, transformOrigin:"top left" }}>
              <div className="phone">
                <div className="phone-screen">
                  <div className="phone-header"><div className="phone-avatar" /> <div>Contacto</div></div>
                  <div className="phone-chat">
                    <div className="bubble-row">
                      <div className="bubble">
                        <span dangerouslySetInnerHTML={{ __html: preview }} />
                        <div className="bubble-meta">12:45 ✓✓</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="hint">La vista previa es orientativa; WhatsApp aplica su propio parser.</div>
        </div>

        {/* PREVIEW EMAIL */}
        {sendEmail && (
          <div className="space-y-2">
            <label className="text-xs text-slate-400">Vista previa (Email)</label>
            <div style={{ transform:`scale(${zoom})`, transformOrigin:"top left" }}>
              <div className="mail">
                <div className="mail-head">
                  <div className="mail-row"><span className="mail-dot" /> <span>De:</span> <span className="font-medium">Tu Empresa &lt;no-reply@tuempresa.com&gt;</span></div>
                  <div className="mail-row"><span className="mail-dot" /> <span>Para:</span> <span className="font-medium">Contacto &lt;cliente@dominio.com&gt;</span></div>
                </div>
                <div className="mail-body">
                  <div className="mail-subject">{templateEmailSubject || "(Sin asunto)"}</div>
                  <div className="prose prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: toEmailHtml(templateEmailBody) }} />
                </div>
              </div>
            </div>
            <div className="hint">Los clientes de correo pueden renderizar de forma distinta.</div>
          </div>
        )}
      </div>
    </section>
  );
}

// Utilidad: convierte texto plano a HTML simple. Si ya es HTML, lo deja igual.
function toEmailHtml(body = "") {
  const isHtml = /<[^>]+>/g.test(body);
  if (isHtml) return body;
  const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc(body).replace(/\n/g, "<br/>");
}
