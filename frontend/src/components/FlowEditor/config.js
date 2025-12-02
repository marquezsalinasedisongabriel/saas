export const NODE_KINDS = [
{ type: "Start", label: "Inicio" },
{ type: "Message", label: "Mensaje" },
{ type: "Condition", label: "Condición (IF)" },
{ type: "APICall", label: "Web Service" },
{ type: "AssignLead", label: "Asignar Responsable" },
{ type: "End", label: "Fin" },
{ type: "ExternalProcessor", label: "External (n8n)" },
];


export const defaultDraft = {
id: "nuevo_flow",
name: "Nuevo flujo",
accountId: "wa_acc_01",
triggers: [],
nodes: {},
};