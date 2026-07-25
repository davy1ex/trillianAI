export type Provider = 'lmstudio' | 'openrouter'

export const PROVIDER_LABELS: Record<Provider, string> = {
  lmstudio: 'LM Studio',
  openrouter: 'OpenRouter',
}

export const OPENROUTER_DEFAULT_MODELS = [
  'openai/gpt-4o-mini',
  'openai/gpt-4o',
  'openai/gpt-5',
  'openai/o3-mini',
  'openai/o4-mini',
  'anthropic/claude-sonnet-4',
  'anthropic/claude-haiku-4',
  'google/gemini-2.5-flash',
  'google/gemini-2.5-pro',
  'meta-llama/llama-4',
  'deepseek/deepseek-chat',
  'deepseek/deepseek-v4-flash',
  'mistral/mistral-large',
]
