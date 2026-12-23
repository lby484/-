import { IconMenu } from './icons'

interface TopBarProps {
  onMenu: () => void
}

/** 仅移动端显示的顶栏（菜单按钮）；桌面端控件都在输入框内 */
export default function TopBar({ onMenu }: TopBarProps) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-gray-100 px-3 md:hidden">
      <button
        type="button"
        onClick={onMenu}
        className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
        aria-label="打开侧边栏"
      >
        <IconMenu size={20} />
      </button>
      <div className="flex items-center gap-1.5">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-brand text-xs font-bold text-white">
          D
        </div>
        <span className="text-sm font-semibold text-gray-800">DeepSeek</span>
      </div>
    </header>
  )
}
