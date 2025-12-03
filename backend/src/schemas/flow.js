// src/schemas/flow.js
import { z } from "zod";

// ---------- piezas base ----------
const TriggerSchema = z.object({
  type: z.enum(["onFirstContact", "onMessage", "onTimeout"]),
  start: z.string(),
  match: z
    .object({
      mode: z.enum(["equals", "contains", "regex"]).optional(),
      value: z.string().optional(),
    })
    .optional(),
});

const MenuOptionMatcher = z.object({
  mode: z.enum(["equals", "contains", "regex", "number"]).default("equals"),
  value: z.string().optional(),
});

const MenuOption = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  matchers: z.array(MenuOptionMatcher).min(1).optional(),
});

const BaseNode = z.object({
  type: z.enum([
    "Start",
    "Message",
    "Input",
    "Menu",
    "APICall",
    "Condition",
    "Delay",
    "SetVar",
    "GoTo",
    "HumanHandoff",
    "End",
  ]),
  next: z.string().optional(),
  saveAs: z.string().optional(),
});

const MessageNode = BaseNode.extend({
  type: z.literal("Message"),
  payload: z.object({ text: z.string().min(1) }),
});

const InputNode = BaseNode.extend({
  type: z.literal("Input"),
  payload: z.object({
    ask: z.string().min(1),
    validate: z
      .object({
        mode: z.enum(["regex", "contains"]).optional(),
        value: z.string().optional(),
      })
      .optional(),
    reprompt: z.string().optional(),
  }),
});

const MenuNode = BaseNode.extend({
  type: z.literal("Menu"),
  payload: z.object({
    text: z.string().min(1),
    options: z.array(MenuOption).min(1),
    reprompt: z.string().optional(),
  }),
  routes: z.record(z.string(), z.string()).optional(), // { optionId -> nextNodeId }
  fallback: z.string().optional(),
});

const StartNode = BaseNode.extend({ type: z.literal("Start") });
const EndNode   = BaseNode.extend({ type: z.literal("End") });

// Para nodos “placeholder” (si aún no editas propiedades específicas):
const APICallNode      = BaseNode.extend({ type: z.literal("APICall") });
const HumanHandoffNode = BaseNode.extend({ type: z.literal("HumanHandoff") });

const AllowedNodes = z.union([
  StartNode,
  MessageNode,
  InputNode,
  MenuNode,
  EndNode,
  APICallNode,
  HumanHandoffNode,
]);

// ---------- CORE sin refinamientos ----------
const FlowCoreSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  accountId: z.string().min(1),
  triggers: z.array(TriggerSchema).min(1),
  nodes: z.record(z.string(), AllowedNodes),
});

// ---------- DRAFT con refinamientos ----------
export const FlowDraftSchema = FlowCoreSchema
  .superRefine((data, ctx) => {
    // Debe existir nodo 'start' de tipo Start
    const start = data.nodes?.["start"];
    if (!start || start.type !== "Start") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Debe existir un nodo 'start' de tipo Start",
      });
    }

    // Consistencia de MENÚ: cada opción debe tener route
    Object.entries(data.nodes || {}).forEach(([id, node]) => {
      if (node.type === "Menu") {
        const optIds = (node.payload?.options || []).map((o) => o.id);
        const routes = Object.keys(node.routes || {});
        optIds.forEach((oid) => {
          if (!routes.includes(oid)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `El menú '${id}' no tiene route para la opción '${oid}'`,
            });
          }
        });
      }
    });
  });

// ---------- VERSION (NO usar .extend sobre uno con refine) ----------
export const FlowVersionSchema = FlowCoreSchema.safeExtend({
  version: z.number().int().nonnegative(),
});
