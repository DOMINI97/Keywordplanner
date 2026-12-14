import { prisma } from "../db";
import {
  AI_MODES,
  aiDefaults,
  isAiMode,
  isAiProvider,
} from "./ai-manager";

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;

export function validateAiPreferenceInput(input = {}, env = process.env) {
  const defaults = aiDefaults(env);
  const mode = String(input.mode ?? defaults.mode).trim();
  if (!isAiMode(mode)) throw new Error("Choose a supported AI mode.");

  const rawProvider = input.provider === "" || input.provider === null ? null : String(input.provider ?? "").trim();
  const provider = rawProvider || null;
  if (provider && !isAiProvider(provider)) throw new Error("Choose a supported AI provider.");
  if (mode === "manual" && !provider) throw new Error("Choose an AI provider for manual selection.");
  if (mode !== "manual" && provider && !isAiProvider(provider)) throw new Error("Choose a supported AI provider.");

  const cleanModel = (value, label) => {
    const text = String(value ?? "").trim();
    if (!text) return null;
    if (!MODEL_PATTERN.test(text)) throw new Error(`Provide a valid ${label} model name.`);
    return text;
  };

  return {
    mode,
    provider,
    ollamaModel: cleanModel(input.ollamaModel, "Ollama"),
    geminiModel: cleanModel(input.geminiModel, "Gemini"),
    fallback: input.fallback === undefined ? defaults.fallback : Boolean(input.fallback),
  };
}

export async function getAiPreference(userId) {
  const defaults = aiDefaults();
  if (!userId) {
    return { ...defaults, stored: false, availableModes: AI_MODES };
  }
  const row = await prisma.aiPreference.findUnique({ where: { userId } });
  if (!row) {
    return {
      mode: defaults.mode,
      provider: defaults.provider,
      ollamaModel: defaults.ollamaModel,
      geminiModel: defaults.geminiModel,
      fallback: defaults.fallback,
      stored: false,
      availableModes: AI_MODES,
    };
  }
  return {
    mode: isAiMode(row.mode) ? row.mode : defaults.mode,
    provider: isAiProvider(row.provider) ? row.provider : null,
    ollamaModel: row.ollamaModel || defaults.ollamaModel,
    geminiModel: row.geminiModel || defaults.geminiModel,
    fallback: Boolean(row.fallback),
    stored: true,
    updatedAt: row.updatedAt,
    availableModes: AI_MODES,
  };
}

export async function saveAiPreference({ userId, input }) {
  if (!userId) throw new Error("Sign in to save AI settings.");
  const clean = validateAiPreferenceInput(input);
  const defaults = aiDefaults();
  const row = await prisma.aiPreference.upsert({
    where: { userId },
    update: clean,
    create: { userId, ...clean },
  });
  return {
    mode: row.mode,
    provider: row.provider,
    ollamaModel: row.ollamaModel || defaults.ollamaModel,
    geminiModel: row.geminiModel || defaults.geminiModel,
    fallback: Boolean(row.fallback),
    stored: true,
    updatedAt: row.updatedAt,
    availableModes: AI_MODES,
  };
}
