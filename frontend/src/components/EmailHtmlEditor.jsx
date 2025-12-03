// src/components/EmailHtmlEditorJodit.jsx
import { useMemo, useRef } from "react";
import JoditEditor from "jodit-react";

export default function EmailHtmlEditorJodit({
  value,
  onChange,
  variables = ["nombre", "fecha", "hora", "lugar", "link"],
  theme = {},
  onThemeChange = () => {},
  onUploadLogo = async () => null,
}) {
  const ref = useRef(null);

  // CSS variables + reglas base para email (fondo blanco, texto negro)
  const cssVars = useMemo(() => {
    const t = {
      primary: theme.primary || "#2563eb",
      secondary: theme.secondary || "#6366f1",
      accent: theme.accent || "#f59e0b",
      neutral: theme.neutral || "#111827",
      bg: theme.bg || "#ffffff",     // fondo blanco por defecto
      text: theme.text || "#111827", // texto negro por defecto
    };
    return `:root{--primary:${t.primary};--secondary:${t.secondary};--accent:${t.accent};--neutral:${t.neutral};--bg:${t.bg};--text:${t.text}}
    .chip-var{background:#FDE68A;color:#111827;padding:0 4px;border-radius:4px}
    /* Reglas base para el HTML del email */
    body{background:var(--bg);color:var(--text);}
    p,div,span,li,td,th{color:var(--text);}
    a{color:var(--primary);}`;
  }, [theme]);

  const config = useMemo(
    () => ({
      readonly: false,
      height: 520,
      toolbarAdaptive: false,
      buttons:
        "bold,italic,underline,|,ul,ol,|,left,center,right,|,link,|,eraser,fullsize,source",
      // Evita limpieza agresiva
      cleanHTML: { removeTags: [], replaceNBSP: false },
      // Asegura que lo NUEVO se escriba en negro
      defaultStyle: "color:#111827;",
    }),
    []
  );

  const toChips = (html) =>
    html?.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (_m, v) => `<span class="chip-var">{${v}}</span>`) ||
    "";

  const stripChips = (html) =>
    (html || "").replace(
      /<span[^>]*class="[^"]*chip-var[^"]*"[^>]*>\{([^}]+)\}<\/span>/g,
      "{$1}"
    );

  const ensureStyle = (html) => {
    const styleTag = `<style data-email-theme-vars>${cssVars}</style>`;
    return (html || "").includes("data-email-theme-vars") ? html : `${styleTag}\n${html || ""}`;
  };

  const normalizeWhites = (html) =>
    (html || "").replace(/color\s*:\s*(#fff(fff)?|white)\b/gi, "color:#111827");

  const insertVar = (v) => {
    const ed = ref.current;
    if (!ed) return;
    ed.selection?.insertHTML?.(`<span class="chip-var">{${v}}</span>`);
  };

  const insertLogoMarkerIfMissing = (html) =>
    /\{\{LOGO_URL\}\}/.test(html)
      ? html
      : `<p style="text-align:center;margin:0 0 16px 0"><img src="{{LOGO_URL}}" alt="Logo" style="max-width:180px;display:inline-block"/></p>${html ||
          ""}`;

  return (
    <div className="grid gap-3">
      {/* Controles de tema + logo */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs text-slate-400">Logo</label>
        <input
          type="file"
          accept="image/*"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const url = await onUploadLogo(f);
            onThemeChange({ ...theme, logoUrl: url });
          }}
        />
        <small className="text-slate-400">
          Los colores se inyectan en el HTML mediante CSS variables.
        </small>
        {["primary", "secondary", "accent", "neutral"].map((k) => (
          <label key={k} className="flex items-center gap-2 text-xs">
            <span className="capitalize">{k}</span>
            <input
              type="color"
              value={
                theme[k] ||
                { primary: "#2563eb", secondary: "#6366f1", accent: "#f59e0b", neutral: "#111827" }[
                  k
                ]
              }
              onChange={(e) => onThemeChange({ ...theme, [k]: e.target.value })}
            />
          </label>
        ))}
        {/* Menú de variables */}
        <select
          defaultValue=""
          className="border rounded px-2 py-1 text-sm"
          onChange={(e) => {
            if (e.target.value) {
              insertVar(e.target.value);
              e.target.value = "";
            }
          }}
        >
          <option value="" disabled>
            Variables
          </option>
          {variables.map((v) => (
            <option key={v} value={v}>
              {`{${v}}`}
            </option>
          ))}
        </select>
      </div>

      {/* Editor */}
      <JoditEditor
        ref={ref}
        value={toChips(value || "")}
        config={config}
        onChange={(html) => {
          // 1) Quita chips -> {var}
          // 2) Normaliza colores blancos a negro
          // 3) Asegura <style> con variables del tema
          const clean = ensureStyle(normalizeWhites(stripChips(html || "")));
          onChange?.(clean);
        }}
        onBlur={() => {
          // Asegura {{LOGO_URL}} al menos una vez
          const ed = ref.current;
          if (!ed) return;
          const html = ed.value || "";
          const withLogo = insertLogoMarkerIfMissing(html);
          if (withLogo !== html) {
            const clean = ensureStyle(normalizeWhites(stripChips(withLogo)));
            ed.value = toChips(withLogo);
            onChange?.(clean);
          }
        }}
      />

      {/* Estilos para la VISTA del editor (Jodit) */}
      <style>
        {cssVars +
          `
        .jodit-wysiwyg{ color:#111827 !important; background:#ffffff !important; }
        .jodit-wysiwyg *{ color:inherit; }
      `}
      </style>
    </div>
  );
}
