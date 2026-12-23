import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'
const SHOTS = fileURLToPath(new URL('./shots/', import.meta.url))
fs.mkdirSync(SHOTS, { recursive: true })
const log = (...a) => console.log('•', ...a)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

const email = `toolbar_${Date.now()}@example.com`
await page.goto(`${BASE}/register`)
await page.fill('#email', email)
await page.fill('#username', '工具栏测试')
await page.fill('#password', 'password123')
await page.fill('#confirm', 'password123')
await page.getByRole('button', { name: '注册并登录' }).click()
await page.waitForSelector('textarea')

// 1. 控件位于输入框卡片内（与 textarea 同一个最近卡片容器）
const inCard = await page.evaluate(() => {
  const ta = document.querySelector('textarea')
  const card = ta.closest('.rounded-2xl')
  const texts = [...card.querySelectorAll('button')].map((b) => b.innerText.trim() || b.title)
  const header = document.querySelector('header')
  const headerHasControls = header
    ? ['深度思考', '联网搜索', 'DeepSeek Flash', 'DeepSeek V4 Pro'].some((t) => header.innerText.includes(t))
    : false
  return { texts, headerHasControls, headerVisible: header ? getComputedStyle(header).display !== 'none' : false }
})
log('输入框卡片内按钮：', inCard.texts.join(' | '))
if (!inCard.texts.includes('深度思考') || !inCard.texts.includes('联网搜索') || !inCard.texts.includes('DeepSeek Flash'))
  throw new Error('控件未放入输入框卡片内')
if (inCard.headerHasControls) throw new Error('顶栏仍包含控件')
if (inCard.headerVisible) throw new Error('桌面端不应显示顶栏')
await page.screenshot({ path: `${SHOTS}toolbar-01-empty.png` })

// 2. 切换模型 / 开关
await page.getByRole('button', { name: '切换模型' }).click()
await page.waitForTimeout(200)
await page.screenshot({ path: `${SHOTS}toolbar-02-model-menu.png` })
await page.getByRole('button', { name: /DeepSeek V4 Pro/ }).click()
await page.getByRole('button', { name: '深度思考' }).click()
await page.getByRole('button', { name: '联网搜索' }).click()
const pressed = await page.evaluate(() =>
  ['深度思考', '联网搜索'].map((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === t)
    return b?.getAttribute('aria-pressed')
  }),
)
log('开关状态 aria-pressed：', pressed.join(', '))
if (pressed.some((p) => p !== 'true')) throw new Error('开关未生效')

// 3. 发一条真实消息确认流程正常
await page.fill('textarea', '只回复两个字：好的')
await page.keyboard.press('Enter')
await page.waitForFunction(
  () => {
    const stop = document.querySelector('button[title="停止生成"]')
    const md = document.querySelectorAll('.markdown')
    return !stop && md.length > 0 && md[md.length - 1].innerText.includes('好的')
  },
  null,
  { timeout: 120000 },
)
await page.waitForTimeout(2500)
await page.screenshot({ path: `${SHOTS}toolbar-03-chat.png` })
const label = await page.evaluate(() => {
  const els = [...document.querySelectorAll('.markdown')]
  return els[els.length - 1].closest('.group')?.innerText.includes('DeepSeek V4 Pro')
})
log('回答已生成，消息模型标签为 DeepSeek V4 Pro：', label)

// 4. 移动端布局
await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(400)
await page.screenshot({ path: `${SHOTS}toolbar-04-mobile.png` })
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
log('移动端无横向溢出：', !overflow)

console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : '无页面异常')
await browser.close()
console.log('TOOLBAR CHECK PASSED')
