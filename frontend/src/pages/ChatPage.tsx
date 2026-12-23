import { useEffect, useState } from 'react'
import ChatInput from '../components/ChatInput'
import MessageList from '../components/MessageList'
import Sidebar from '../components/Sidebar'
import TopBar from '../components/TopBar'
import { useChatStore } from '../stores/chatStore'
import { useConversationStore } from '../stores/conversationStore'

export default function ChatPage() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const fetchList = useConversationStore((s) => s.fetchList)
  const newChat = useChatStore((s) => s.newChat)

  useEffect(() => {
    void fetchList()
    return () => {
      // 离开聊天页时停止正在进行的生成，回到页面从新对话开始
      newChat()
    }
  }, [fetchList, newChat])

  return (
    <div className="flex h-full overflow-hidden bg-white">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setSidebarOpen(true)} />
        <MessageList />
        <ChatInput />
      </main>
    </div>
  )
}
