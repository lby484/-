import { useEffect, useRef, useState } from 'react'
import { useAuthStore } from '../stores/authStore'
import { useChatStore } from '../stores/chatStore'
import { useConversationStore } from '../stores/conversationStore'
import type { Conversation } from '../types'
import { IconClose, IconDots, IconEdit, IconLogout, IconPlus, IconTrash } from './icons'

interface SidebarProps {
  open: boolean
  onClose: () => void
}

export default function Sidebar({ open, onClose }: SidebarProps) {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  const list = useConversationStore((s) => s.list)
  const loading = useConversationStore((s) => s.loading)
  const activeId = useConversationStore((s) => s.activeId)
  const rename = useConversationStore((s) => s.rename)
  const remove = useConversationStore((s) => s.remove)

  const openConversation = useChatStore((s) => s.openConversation)
  const newChat = useChatStore((s) => s.newChat)

  const [menuId, setMenuId] = useState<number | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const editInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editingId !== null) {
      editInputRef.current?.focus()
      editInputRef.current?.select()
    }
  }, [editingId])

  useEffect(() => {
    if (!menuId) return
    const handler = () => setMenuId(null)
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [menuId])

  const handleNewChat = () => {
    newChat()
    onClose()
  }

  const handleSelect = (id: number) => {
    if (id !== activeId) void openConversation(id)
    onClose()
  }

  const startRename = (conv: Conversation) => {
    setMenuId(null)
    setEditingId(conv.id)
    setDraftTitle(conv.title)
  }

  const commitRename = async () => {
    if (editingId === null) return
    const id = editingId
    const title = draftTitle.trim()
    setEditingId(null)
    if (!title) return
    try {
      await rename(id, title)
    } catch (err) {
      setError(err instanceof Error ? err.message : '重命名失败')
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      const wasActive = activeId === target.id
      await remove(target.id)
      if (wasActive) newChat()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  return (
    <>
      {open && <div className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={onClose} />}

      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-[270px] shrink-0 flex-col border-r border-gray-100 bg-[#f7f8fc] transition-transform duration-200 md:static md:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* 顶部：Logo + 新建对话 */}
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">
              D
            </div>
            <span className="text-[15px] font-semibold text-gray-800">DeepSeek</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-200/60 md:hidden"
            aria-label="关闭侧边栏"
          >
            <IconClose size={18} />
          </button>
        </div>

        <div className="px-3 pt-2 pb-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-brand/30 bg-white px-3 py-2.5 text-sm font-medium text-brand shadow-sm transition hover:bg-brand-soft"
          >
            <IconPlus size={16} />
            开启新对话
          </button>
        </div>

        {/* 会话列表 */}
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1">
          {loading && list.length === 0 && (
            <div className="px-3 py-6 text-center text-xs text-gray-400">加载中…</div>
          )}
          {!loading && list.length === 0 && (
            <div className="px-3 py-6 text-center text-xs text-gray-400">还没有会话，开始新的对话吧</div>
          )}
          <ul className="space-y-0.5">
            {list.map((conv) => {
              const isActive = conv.id === activeId
              const isEditing = editingId === conv.id
              return (
                <li key={conv.id} className="relative">
                  {isEditing ? (
                    <input
                      ref={editInputRef}
                      value={draftTitle}
                      maxLength={120}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onBlur={() => void commitRename()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          void commitRename()
                        } else if (e.key === 'Escape') {
                          setEditingId(null)
                        }
                      }}
                      className="w-full rounded-lg border border-brand/50 bg-white px-2.5 py-2 text-[13px] text-gray-800 outline-none ring-2 ring-brand/15"
                    />
                  ) : (
                    <div
                      onClick={() => handleSelect(conv.id)}
                      className={`group flex cursor-pointer items-center rounded-lg px-2.5 py-2 text-[13px] transition ${
                        isActive
                          ? 'bg-brand-soft font-medium text-brand'
                          : 'text-gray-700 hover:bg-gray-200/50'
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate" title={conv.title}>
                        {conv.title}
                      </span>
                      <button
                        type="button"
                        aria-label="会话操作"
                        onClick={(e) => {
                          e.stopPropagation()
                          setMenuId(menuId === conv.id ? null : conv.id)
                        }}
                        className={`ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-400 hover:bg-gray-300/50 hover:text-gray-700 ${
                          menuId === conv.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        <IconDots size={16} />
                      </button>
                    </div>
                  )}

                  {menuId === conv.id && (
                    <div
                      className="animate-fade-in absolute top-full right-1 z-40 mt-0.5 w-28 rounded-lg border border-gray-200 bg-white p-1 shadow-lg"
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => startRename(conv)}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-gray-700 hover:bg-gray-100"
                      >
                        <IconEdit size={14} />
                        重命名
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuId(null)
                          setDeleteTarget(conv)
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-red-600 hover:bg-red-50"
                      >
                        <IconTrash size={14} />
                        删除
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>

        {/* 底部用户信息 */}
        <div className="flex items-center gap-2 border-t border-gray-200/70 px-3 py-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/15 text-sm font-semibold text-brand">
            {(user?.username || 'U').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-gray-800">{user?.username}</div>
            <div className="truncate text-[11px] text-gray-400">{user?.email}</div>
          </div>
          <button
            type="button"
            title="退出登录"
            onClick={() => void logout()}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-200/60 hover:text-gray-700"
          >
            <IconLogout size={16} />
          </button>
        </div>
      </aside>

      {/* 删除确认弹窗 */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="animate-fade-in w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-gray-800">删除会话</h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">
              确定要删除「{deleteTarget.title}」吗？该会话的所有消息将被永久删除，无法恢复。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 错误提示 */}
      {error && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-gray-900 px-4 py-2 text-sm text-white shadow-lg">
          {error}
          <button type="button" className="ml-3 text-gray-300 hover:text-white" onClick={() => setError(null)}>
            知道了
          </button>
        </div>
      )}
    </>
  )
}
