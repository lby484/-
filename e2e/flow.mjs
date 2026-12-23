import { chromium } from 'playwright-core'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'
const SHOTS = fileURLToPath(new URL('./shots/', import.meta.url))
fs.mkdirSync(SHOTS, { recursive: true })

const shot = (page, name) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: false })
const log = (...a) => console.log('•', ...a)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()

const consoleErrors = []
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text())
})
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`))

const email = `e2e_${Date.now()}@example.com`

// 1. 注册
await page.goto(`${BASE}/register`)
await page.fill('#email', email)
await page.fill('#username', '测试用户')
await page.fill('#password', 'password123')
await page.fill('#confirm', 'password123')
await page.getByRole('button', { name: '注册并登录' }).click()
await page.waitForSelector('textarea')
log('注册并自动登录成功，进入聊天页')
await shot(page, '01-empty')

// 2. 开启 深度思考 + 联网搜索，发送消息
await page.getByRole('button', { name: '深度思考' }).click()
await page.getByRole('button', { name: '联网搜索' }).click()
await page.fill('textarea', '介绍一下深度求索公司')
await page.keyboard.press('Enter')
await page.waitForSelector('text=已搜索 3 个网页', { timeout: 10000 })
await page.waitForSelector('text=已深度思考', { timeout: 10000 })
await page.waitForSelector('text=这是来自 deepseek-flash 的回答', { timeout: 15000 })
await page.waitForSelector('text=公式示例', { timeout: 10000 })
log('深度思考 + 联网搜索 + 流式回答 + Markdown 渲染 完成')
await page.waitForTimeout(800)

// 展开思考块和搜索来源
await page.getByRole('button', { name: '已深度思考' }).click()
await page.getByRole('button', { name: '已搜索 3 个网页' }).click()
await page.waitForTimeout(300)
const thinkingText = await page.locator('text=用户的问题是：介绍一下深度求索公司').count()
if (!thinkingText) throw new Error('思考内容未渲染')
const searchText = await page.locator('text=搜索结果 1：介绍一下深度求索公司').count()
if (!searchText) throw new Error('搜索结果未渲染')
const titleInSidebar = await page.locator('aside').getByText('介绍一下深度求索公司').count()
if (!titleInSidebar) throw new Error('会话标题未自动更新')
log('思考内容 / 搜索来源 / 自动标题 校验通过')
await shot(page, '02-chat-thinking-search')

// 3. 新建对话 + 切换 V4 Pro
await page.getByRole('button', { name: '开启新对话' }).click()
await page.getByRole('button', { name: 'DeepSeek Flash' }).click()
await page.getByRole('button', { name: /DeepSeek V4 Pro/ }).click()
await page.fill('textarea', '写一段代码')
await page.keyboard.press('Enter')
await page.waitForSelector('text=这是来自 deepseek-v4-pro 的回答', { timeout: 15000 })
await page.waitForSelector('.code-block', { timeout: 10000 })
log('模型切换 V4 Pro + 代码块渲染 完成')
await page.waitForTimeout(500)
await shot(page, '03-v4pro-new-chat')

// 4. 重命名（最新会话在第一位）
const firstItem = page.locator('aside ul li').first()
await firstItem.hover()
await firstItem.locator('button[aria-label="会话操作"]').click()
await page.getByRole('button', { name: '重命名' }).click()
await page.locator('aside input').fill('我的重命名会话')
await page.keyboard.press('Enter')
await page.waitForSelector('aside >> text=我的重命名会话')
log('重命名成功')

// 5. 删除（删除第二个会话：介绍一下深度求索公司）
const secondItem = page.locator('aside ul li').nth(1)
await secondItem.hover()
await secondItem.locator('button[aria-label="会话操作"]').click()
await page.getByRole('button', { name: '删除' }).click()
await page.waitForSelector('text=删除会话')
await page.getByRole('button', { name: '删除', exact: true }).last().click()
await page.waitForTimeout(500)
const remaining = await page.locator('aside ul li').count()
if (remaining !== 1) throw new Error(`删除后会话数应为 1，实际 ${remaining}`)
log('删除成功')

// 6. 刷新后仍保持登录，并恢复会话（含思考内容）
await page.reload()
await page.waitForSelector('aside >> text=我的重命名会话', { timeout: 10000 })
log('刷新后保持登录，会话列表恢复')
await page.getByText('我的重命名会话').click()
await page.waitForSelector('text=这是来自 deepseek-v4-pro 的回答', { timeout: 10000 })
await page.waitForSelector('text=已深度思考', { timeout: 5000 })
await shot(page, '04-after-reload')

// 7. 停止生成
await page.getByRole('button', { name: '开启新对话' }).click()
await page.fill('textarea', '请生成一段很长的内容')
await page.keyboard.press('Enter')
await page.waitForSelector('text=正在深度思考', { timeout: 5000 }).catch(() => {})
await page.waitForTimeout(120)
const stopBtn = page.locator('button[title="停止生成"]')
if (await stopBtn.count()) await stopBtn.click()
await page.waitForSelector('text=已停止生成', { timeout: 5000 })
log('停止生成成功')
await page.waitForTimeout(300)
await shot(page, '05-stopped')

// 8. 退出登录
await page.locator('button[title="退出登录"]').click()
await page.waitForSelector('#email', { timeout: 5000 })
log('退出登录成功，跳转登录页')

// 9. 再用密码登录
await page.fill('#email', email)
await page.fill('#password', 'password123')
await page.getByRole('button', { name: '登录', exact: true }).click()
await page.waitForSelector('textarea', { timeout: 5000 })
log('重新登录成功')

if (consoleErrors.length) {
  console.log('CONSOLE ERRORS:\n' + consoleErrors.join('\n'))
} else {
  console.log('无浏览器控制台错误')
}

await browser.close()
console.log('E2E ALL PASSED')
