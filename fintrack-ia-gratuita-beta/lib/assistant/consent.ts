import { aiConfigured } from "@/lib/assistant/llm"
import { interpreterConfigured } from "@/lib/assistant/interpreter"

// External AI is OFF until the user turns it on (stored in this cookie).
export const AI_CONSENT_COOKIE = "fintrack_ai_beta"

export type ExternalProvider = "anthropic" | "gemini" | null

// Anthropic (full AI, paid) takes priority; otherwise Gemini (free-tier interpreter, beta).
export function externalProvider(): ExternalProvider {
  if (aiConfigured()) return "anthropic"
  if (interpreterConfigured()) return "gemini"
  return null
}
