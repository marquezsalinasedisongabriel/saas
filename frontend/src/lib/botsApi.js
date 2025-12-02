// src/lib/botsApi.js
import api from "../auth/api";

const bust = () => `?_=${Date.now()}`;

export const botsApi = {
  list: async () => (await api.get(`/bots${bust()}`)).data?.rows || [],
  create: async (p) => (await api.post(`/bots`, p)).data,            // { id }
  update: async (id, p) => (await api.put(`/bots/${id}`, p)).data,   // { ok:true }
  remove: async (id) => (await api.delete(`/bots/${id}`)).data,
  test: async (id, sample) => (await api.post(`/bots/${id}/test`, { sample })).data,
};

export const channelsApi = {
  list: async () => (await api.get(`/channels${bust()}`)).data?.rows || [],
  toggleBot: async (id, enabled) => (await api.patch(`/channels/${id}/bot-toggle`, { enabled })).data,
  setBot: async (id, bot_id) => (await api.put(`/channels/${id}/bot`, { bot_id })).data,
};
