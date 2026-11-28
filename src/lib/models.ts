export const SUPPORTED_MODELS = [
  'cx/gpt-6-luna',
  'cx/gpt-6-sol',
  'cx/gpt-6.2-sol',
  'cx/gpt-6.1-sol',
  'cx/gpt-6-astra',
  'ag/claude-sonnet-5-5-low',
  'ag/claude-opus-5-5-medium',
  'ag/gemini-4-neon-high',
] as const
export type ModelId = (typeof SUPPORTED_MODELS)[number]
