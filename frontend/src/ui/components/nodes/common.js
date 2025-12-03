// Helpers y constantes compartidas entre inspectores de nodos
export const fileToDataURL = (file) =>
  new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });

export const DEFAULT_LEAD_VARS = [
  "lead.id","lead.name","lead.phone","lead.email","lead.tags","lead.channel","lead.createdAt",
];
export const DEFAULT_CONTACT_VARS = [
  "contact.id","contact.name","contact.phone","contact.email","contact.company",
];

export const OPS = [
  { value: "==", label: "igual a (==)" },
  { value: "!=", label: "distinto (!=)" },
  { value: "contains", label: "contiene" },
  { value: "startsWith", label: "empieza con" },
  { value: "endsWith", label: "termina con" },
  { value: ">", label: ">" },
  { value: ">=", label: ">=" },
  { value: "<", label: "<" },
  { value: "<=", label: "<=" },
  { value: "in", label: "está en (lista)" },
];

export function autoCoerce(value, type) {
  if (type === "text") return JSON.stringify(String(value ?? ""));
  if (type === "number") return String(Number(value ?? 0));
  if (type === "bool") return String(String(value).toLowerCase() === "true");
  if (type === "list") {
    const arr = String(value ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const parts = arr.map((v) => {
      if (/^(true|false)$/i.test(v)) return String(v.toLowerCase() === "true");
      if (!Number.isNaN(Number(v)) && v.trim() !== "") return String(Number(v));
      return JSON.stringify(v);
    });
    return `[${parts.join(", ")}]`;
  }
  const v = String(value ?? "");
  if (/^(true|false)$/i.test(v)) return String(v.toLowerCase() === "true");
  if (!Number.isNaN(Number(v)) && v.trim() !== "") return String(Number(v));
  return JSON.stringify(v);
}

export function buildExpr(variable, operator, value, valueType = "auto") {
  const left = variable || "";
  const right = autoCoerce(value, valueType);
  if (!left) return "";
  switch (operator) {
    case "contains":   return `${left}?.includes(${right})`;
    case "startsWith": return `${left}?.startsWith(${right})`;
    case "endsWith":   return `${left}?.endsWith(${right})`;
    case "in":         return `${right}.includes(${left})`;
    default:           return `${left} ${operator} ${right}`;
  }
}
