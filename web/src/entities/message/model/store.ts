import { create } from 'zustand'
import type { Message, MessageRole, PlanTask, ToolCall, ToolCallStatus } from './types'

function createId(): string {
  return crypto.randomUUID()
}

function timestamp(): string {
  return new Date().toISOString()
}

interface MessageState {
  messagesByConversation: Record<string, Message[]>
  setMessages: (conversationId: string, messages: Message[]) => void
  addMessage: (conversationId: string, role: MessageRole, content: string, reasoning?: string) => Message
  appendChunk: (conversationId: string, content: string, reasoning?: string) => void
  setToolCall: (conversationId: string, toolCall: Partial<ToolCall>) => void
  updateToolCallStatus: (conversationId: string, status: ToolCallStatus) => void
  setPlan: (conversationId: string, tasks: PlanTask[]) => void
  updatePlanTask: (conversationId: string, taskIndex: number, status: 'completed' | 'cancelled') => void
}

export const useMessageStore = create<MessageState>((set) => ({
  messagesByConversation: {},

  setMessages: (conversationId, messages) => {
    const raw = messages as any[]
    const normalized = raw.map(m => ({
      ...m,
      toolCalls: m.toolCalls ?? (m.toolCall ? [m.toolCall] : []),
    }))
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: normalized,
      },
    }))
  },

  addMessage: (conversationId, role, content, reasoning) => {
    const message: Message = {
      id: createId(),
      role,
      content,
      reasoning: reasoning ?? null,
      toolCalls: [],
      plan: null,
      createdAt: timestamp(),
    }
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: [
          ...(state.messagesByConversation[conversationId] ?? []),
          message,
        ],
      },
    }))
    return message
  },

  appendChunk: (conversationId, content, reasoning) => {
    set((state) => {
      const messages = state.messagesByConversation[conversationId]
      if (!messages || messages.length === 0) return state

      const last = messages[messages.length - 1]
      if (last.role !== 'assistant') return state

      const updated = [...messages]
      updated[updated.length - 1] = {
        ...last,
        content: last.content + content,
        reasoning:
          reasoning !== undefined
            ? (last.reasoning ?? '') + reasoning
            : last.reasoning,
      }

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: updated,
        },
      }
    })
  },

  setToolCall: (conversationId, toolCall: Partial<ToolCall>) => {
    set((state) => {
      const messages = state.messagesByConversation[conversationId]
      if (!messages || messages.length === 0) return state

      const updated = [...messages]
      const last = updated[updated.length - 1]
      const toolCalls = last.toolCalls ?? []

      if (toolCall.id) {
        if (toolCalls.some(t => t.id === toolCall.id)) {
          // Has id & found → merge into existing
          updated[updated.length - 1] = {
            ...last,
            toolCalls: toolCalls.map(t => t.id === toolCall.id ? { ...t, ...toolCall } : t),
          }
        } else {
          // Has id but not found → append new tool call
          const newToolCall: ToolCall = { tool: '', query: '', status: 'inferencing', ...toolCall }
          updated[updated.length - 1] = {
            ...last,
            toolCalls: [...toolCalls, newToolCall],
          }
        }
      } else if (toolCalls.length > 0) {
        // No id → merge metadata into last tool call (e.g. searching_done, scraping_start)
        const lastIdx = toolCalls.length - 1
        const merged = [...toolCalls]
        merged[lastIdx] = { ...merged[lastIdx], ...toolCall }
        updated[updated.length - 1] = { ...last, toolCalls: merged }
      } else {
        // No existing tool calls at all → append
        const newToolCall: ToolCall = { tool: '', query: '', status: 'inferencing', ...toolCall }
        updated[updated.length - 1] = {
          ...last,
          toolCalls: [newToolCall],
        }
      }

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: updated,
        },
      }
    })
  },

  updateToolCallStatus: (conversationId, status) => {
    set((state) => {
      const messages = state.messagesByConversation[conversationId]
      if (!messages || messages.length === 0) return state

      const updated = [...messages]
      const last = updated[updated.length - 1]
      const toolCalls = last.toolCalls ?? []
      if (toolCalls.length === 0) return state

      updated[updated.length - 1] = {
        ...last,
        toolCalls: toolCalls.map(t => ({ ...t, status })),
      }

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: updated,
        },
      }
    })
  },

  setPlan: (conversationId, tasks) => {
    set((state) => {
      const messages = state.messagesByConversation[conversationId]
      if (!messages || messages.length === 0) return state

      const updated = [...messages]
      const last = updated[updated.length - 1]
      if (last.role !== 'assistant') return state

      updated[updated.length - 1] = { ...last, plan: tasks }
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: updated,
        },
      }
    })
  },

  updatePlanTask: (conversationId, taskIndex, status) => {
    set((state) => {
      const messages = state.messagesByConversation[conversationId]
      if (!messages || messages.length === 0) return state
      if (!messages[messages.length - 1].plan) return state

      const updated = [...messages]
      const last = updated[updated.length - 1]
      const plan = last.plan!.map((t, i) =>
        i === taskIndex ? { ...t, status } : t,
      )
      updated[updated.length - 1] = { ...last, plan }
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: updated,
        },
      }
    })
  },
}))
