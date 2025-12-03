import React from "react";
import {
  MessageNodeInspector,
  ConditionNodeInspector,
  APICallNodeInspector,
  AssignLeadNodeInspector,
  DelayWaitNodeInspector,
  MenuNodeInspector,
  KeywordRouterNodeInspector,
} from "./components/nodes";

export default function Inspector({ selected, onUpdate, leadVars, contactVars }) {
  if (!selected) return <div style={{ padding: 16, opacity: 0.75 }}>Selecciona un bloque</div>;

  const data = selected.data || {};
  const type = data.nodeType || selected.type || "default";
  const onChange = (nextData) => onUpdate({ ...selected, data: { ...nextData, nodeType: type } });

  switch (type) {
    case "Message":         return <MessageNodeInspector data={data} onChange={onChange} leadVars={leadVars} contactVars={contactVars} />;
    case "Menu":            return <MenuNodeInspector    data={data} onChange={onChange} />;
    case "KeywordRouter":   return <KeywordRouterNodeInspector data={data} onChange={onChange} />;
    case "Condition":       return <ConditionNodeInspector data={data} onChange={onChange} leadVars={leadVars} contactVars={contactVars} />;
    case "APICall":         return <APICallNodeInspector data={data} onChange={onChange} label="Web Service" />;
    case "ExternalProcessor": return <APICallNodeInspector data={data} onChange={onChange} label="External (n8n)" />;
    case "AssignLead":      return <AssignLeadNodeInspector data={data} onChange={onChange} />;
    case "Delay":
    case "Wait":
    case "DelayWait":       return <DelayWaitNodeInspector data={data} onChange={onChange} />;
    default:                return <div style={{ padding: 16 }}>Bloque sin configuración.</div>;
  }
}
