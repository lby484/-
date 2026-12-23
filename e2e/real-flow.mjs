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
const consoleErrors = []
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`))

const email = `real_${Date.now()}@example.com`
await page.goto(`${BASE}/register`)
await page.fill('#email', email)
await page.fill('#username', '真实联调')
await page.fill('#password', 'password123')
await page.fill('#confirm', 'password123')
await page.getByRole('button', { name: '注册并登录' }).click()
await page.waitForSelector('textarea')
log('注册并登录成功')

// 开启联网搜索（深度思考保持关闭）
await page.getByRole('button', { name: '联网搜索' }).click()

const prompt =
  '请用 Markdown 格式介绍杭州西湖：包含一个二级标题、一个三条要点的无序列表、一个两列的表格、一段 Python 代码块和一行加粗结论，总字数约 300 字。'
await page.fill('textarea', prompt)
await page.keyboard.press('Enter')

const samples = []
const start = Date.now()
while (Date.now() - start < 180000) {
  const info = await page.evaluate(() => {
    const el = document.querySelector('.markdown')
    const stop = document.querySelector('button[title="停止生成"]')
    const searchBtn = [...document.querySelectorAll('button')].find((b) =>
      /已搜索 \d+ 个网页/.test(b.innerText),
    )
    return {
      len: el ? el.innerText.length : 0,
      li: el ? el.querySelectorAll('li').length : 0,
      table: el ? el.querySelectorAll('table').length : 0,
      strong: el ? el.querySelectorAll('strong').length : 0,
      pre: el ? el.querySelectorAll('.code-block').length : 0,
      streaming: !!stop,
      searchCard: searchBtn ? searchBtn.innerText : null,
    }
  })
  samples.push({ t: Date.now() - start, ...info })
  if (!info.streaming && info.len > 0) break
  await page.waitForTimeout(80)
}

const final = samples[samples.length - 1]
const during = samples.filter((s) => s.len > 0 && s.len < final.len * 0.97)
const markdownDuring = during.filter((s) => s.li > 0 || s.strong > 0 || s.table > 0 || s.pre > 0)
log(`采样 ${samples.length} 次，最终长度 ${final.len} 字，流式过程中间态 ${during.length} 个，其中已渲染出 Markdown 结构（列表/表格/代码块/加粗）的中间态 ${markdownDuring.length} 个`)
log('前几个中间态：', during.slice(0, 6).map((s) => `${s.t}ms len=${s.len} li=${s.li} strong=${s.strong}`).join(' | '))
log('最终 DOM: li=%d table=%d pre=%d strong=%d', final.li, final.table, final.pre, final.strong)
log('搜索卡片：', final.searchCard)

if (final.searchCard) {
  await page.getByRole('button', { name: final.searchCard }).click()
  const links = await page.locator('.markdown ~ *, .bg-gray-50\\/80 a, a[target="_blank"]').count()
  await page.waitForTimeout(300)
}
await page.waitForTimeout(2500) // 等标题生成
await page.screenshot({ path: `${SHOTS}real-search-markdown.png` })
const title = await page.locator('aside ul li').first().innerText()
log('会话标题：', title.replace(/\s+/g, ' '))

console.log(consoleErrors.length ? 'CONSOLE ERRORS:\n' + consoleErrors.join('\n') : '无浏览器控制台错误')
await browser.close()
