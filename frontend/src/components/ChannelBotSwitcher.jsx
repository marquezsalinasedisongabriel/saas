// src/components/ChannelBotSwitcher.jsx
import { useEffect, useState, useMemo } from "react";
import { botsApi, channelsApi } from "../lib/botsApi";

export default function ChannelBotSwitcher({ channel, onChanged }) {
  const [bots, setBots] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => { (async () => setBots(await botsApi.list()))(); }, []);

  const activeBots = useMemo(() => bots.filter(b => b.is_active), [bots]);

  const toggle = async (enabled) => {
    setSaving(true);
    try {
      await channelsApi.toggleBot(channel.id, enabled);
      onChanged?.({ ...channel, bot_enabled: enabled ? 1 : 0 });
    } finally { setSaving(false); }
  };

  const setBot = async (bot_id) => {
    setSaving(true);
    try {
      await channelsApi.setBot(channel.id, Number(bot_id));
      // refrescamos desde /channels para traer nombre/id
      const list = await channelsApi.list();
      const updated = list.find(x => x.id === channel.id);
      onChanged?.(updated || channel);
    } finally { setSaving(false); }
  };

  return (
    <div style={{ marginTop: 10, borderTop:"1px dashed #334155", paddingTop:10 }}>
      <div style={{
        display:"grid",
        gridTemplateColumns: "minmax(160px, 1fr) minmax(220px, 1.2fr)",
        gap: 8,
        alignItems:"center"
      }}>
        <label style={{ display:"inline-flex", alignItems:"center", gap:10 }}>
          <input
            type="checkbox"
            checked={!!channel.bot_enabled}
            onChange={(e)=>toggle(e.target.checked)}
            disabled={saving}
          />
          <span style={{ fontWeight:600 }}>Bot activo en este canal</span>
        </label>

        <div style={{ display:"flex", gap:8, alignItems:"center", justifyContent:"flex-end" }}>
          <select
            className="input"
            value={channel.bot_id || ""}
            onChange={(e)=>setBot(e.target.value)}
            disabled={!channel.bot_enabled || saving}
            title={!channel.bot_enabled ? "Activa el bot para elegir" : "Selecciona un bot"}
            style={{ minWidth: 220 }}
          >
            <option value="" disabled>Selecciona bot</option>
            {activeBots.map(b => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>

          <span style={{
            fontSize:12,
            padding: "4px 8px",
            borderRadius: 999,
            background: "rgba(148,163,184,0.15)",
            border: "1px solid rgba(148,163,184,0.25)"
          }}>
            {channel.bot_name ? `Bot: ${channel.bot_name}` : "Sin bot asignado"}
          </span>
        </div>
      </div>
    </div>
  );
}
