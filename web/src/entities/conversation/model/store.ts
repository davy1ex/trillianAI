import { create } from 'zustand'
import type { Conversation } from './types'

interface ConversationState {
  conversations: Conversation[]
  activeConversationId: string | null
  streamingConversationId: string | null
  setConversations: (conversations: Conversation[]) => void
  setActiveConversation: (id: string) => void
  addConversation: (conversation: Conversation) => void
  renameConversation: (id: string, title: string) => void
  setStreamingConversation: (id: string | null) => void
}

function sortByUpdatedAt(conversations: Conversation[]): Conversation[] {
  return [...conversations].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  )
}

export const useConversationStore = create<ConversationState>((set) => ({
  conversations: [],
  activeConversationId: null,
  streamingConversationId: null,

  setConversations: (conversations) =>
    set({ conversations: sortByUpdatedAt(conversations) }),

  setActiveConversation: (id) =>
    set({ activeConversationId: id }),

  addConversation: (conversation) =>
    set((state) => ({
      conversations: sortByUpdatedAt([...state.conversations, conversation]),
      activeConversationId: conversation.id,
    })),

  renameConversation: (id, title) =>
    set((state) => ({
      conversations: sortByUpdatedAt(
        state.conversations.map((c) =>
          c.id === id ? { ...c, title, updatedAt: new Date().toISOString() } : c,
        ),
      ),
    })),

  setStreamingConversation: (id) =>
    set({ streamingConversationId: id }),
}))
