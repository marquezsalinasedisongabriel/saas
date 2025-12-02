// ---------- src/ui/flowConfig.js ----------
export const NODE_KINDS = [
  { type: "Start", label: "Inicio" },
  { type: "Message", label: "Mensaje" },
  { type: "Menu", label: "Menú" },                 // 👈 nuevo
  { type: "KeywordRouter", label: "Router Palabras" }, // 👈 nuevo
  { type: "Condition", label: "Condición (IF)" },
  { type: "APICall", label: "Web Service" },
  { type: "AssignLead", label: "Asignar Responsable" },
  { type: "Delay", label: "Delay / Wait" },
  { type: "ExternalProcessor", label: "External (n8n)" },
  { type: "End", label: "Fin" },
];



export const defaultDraft = {
id: "nuevo_flow",
name: "Nuevo flujo",
accountId: "wa_acc_01",
triggers: [],
nodes: {},
};