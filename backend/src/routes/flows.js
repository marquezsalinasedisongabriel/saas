// src/routes/flows.js
import { Router } from "express";
import { FlowRepo, FlowVersionRepo } from "../models/flow.repo.js";
import { z } from "zod";
import { FlowDraftSchema, FlowVersionSchema } from "../schemas/flow.js"; // si usas TS transpila a .js

const r = Router();

// Crear borrador
r.post("/", (req, res, next) => {
  try {
    const draft = FlowDraftSchema.parse(req.body);
    const id = FlowRepo.createDraft(draft);
    res.status(201).json({ ok: true, id });
  } catch (e) {
    next(e);
  }
});

// Leer borrador
r.get("/:id", (req, res, next) => {
  try {
    const draft = FlowRepo.getDraft(req.params.id);
    if (!draft) return res.status(404).json({ error: "no encontrado" });
    res.json({ ok: true, draft });
  } catch (e) {
    next(e);
  }
});

// Actualizar borrador (upsert)
r.put("/:id", (req, res, next) => {
  try {
    const draft = FlowDraftSchema.parse(req.body);
    if (draft.id !== req.params.id) {
      return res.status(400).json({ error: "id body debe coincidir con :id" });
    }
    FlowRepo.upsertDraft(draft);
    res.json({ ok: true, draft });
  } catch (e) {
    next(e);
  }
});

// Validar
r.post("/:id/validate", (req, res) => {
  const parsed = FlowDraftSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ ok: false, issues: parsed.error.issues });
  res.json({ ok: true });
});

// Publicar versión inmutable
r.post("/:id/publish", (req, res, next) => {
  try {
    const draft = FlowRepo.getDraft(req.params.id);
    if (!draft) return res.status(404).json({ error: "no encontrado" });
    const versioned = FlowVersionSchema.parse({ ...draft, version: 0 }); // solo para validar
    const v = FlowVersionRepo.publish({ ...draft }); // calcula next internamente
    res.status(201).json({ ok: true, version: v });
  } catch (e) {
    next(e);
  }
});

// Obtener versión publicada
r.get("/versions/:flowId/:version", (req, res, next) => {
  try {
    const flow = FlowVersionRepo.getVersion(
      req.params.flowId,
      Number(req.params.version)
    );
    if (!flow) return res.status(404).json({ error: "no encontrado" });
    res.json({ ok: true, flow });
  } catch (e) {
    next(e);
  }
});

export default r;
