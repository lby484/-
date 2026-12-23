# DeepSeek 风格聊天应用 — 技术设计方案

> 技术栈：React (Vite + TS) / FastAPI / MySQL 8.0
> 目标：类 DeepSeek 聊天页，含登录注册、会话管理、深度思考、联网搜索、Flash / V4 Pro 模型切换。

---

## 1. 总体架构

```
┌─────────────────────────────┐        ┌──────────────────────────────────┐        ┌──────────────┐
│  React SPA (Vite + TS)      │  HTTP  │  FastAPI (async)                 │  SQL   │  MySQL 8.0   │
│  Tailwind + Zustand         │◄──────►│  ├─ /api/auth/*      JWT 认证     │◄──────►│  users       │
│  react-router               │  SSE   │  ├─ /api/conversations/*   CRUD  │        │  conversations│
│                             │◄───────│  └─ /api/chat/completions 流式   │        │  messages    │
└─────────────────────────────┘        └───────────┬──────────┬───────────┘        └──────────────┘
                                                   │          │
                                         OpenAI 兼容协议        搜索 API（可选）
                                                   ▼          ▼
                                     上游 LLM（DeepSeek 官方）  DeepSeek Search API / Tavily
```

要点：
- **模型名解耦**：前端只认逻辑模型 `flash` / `v4-pro`，后端配置表把它们映射到上游真实模型名（如 `deepseek-chat` / `deepseek-reasoner` 或网关上的对应模型），换供应商只改 `.env`。
- **流式输出统一走 SSE**（`POST` + `fetch` 读流，前端用 `AbortController` 实现停止生成）。
- **联网搜索是后端 RAG 流程**：先搜 → 埋点事件推给前端 → 结果拼进上下文 → 再调 LLM，兼容所有 OpenAI 协议的模型。
- API Key 只存后端 `.env`，前端永远拿不到。

---

## 2. 目录结构（monorepo）

```
deepseek-clone/
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI 入口、CORS、路由挂载
│   │   ├── config.py               # pydantic-settings 读 .env
│   │   ├── database.py             # async engine / session
│   │   ├── models/                 # SQLAlchemy ORM
│   │   │   ├── user.py
│   │   │   ├── conversation.py
│   │   │   └── message.py
│   │   ├── schemas/                # Pydantic 请求/响应模型
│   │   ├── api/
│   │   │   ├── auth.py
│   │   │   ├── conversations.py
│   │   │   └── chat.py
│   │   ├── services/
│   │   │   ├── auth_service.py     # 密码哈希、JWT
│   │   │   ├── llm_service.py      # OpenAI 兼容客户端、流式解析
│   │   │   ├── search_service.py   # 联网搜索
│   │   │   ├── chat_service.py     # 编排：历史截断、搜索、模型调用
│   │   │   └── title_service.py    # 会话标题生成
│   │   └── deps.py                 # get_db / get_current_user
│   ├── alembic/                    # 数据库迁移
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── api/                    # http.ts（带 token 刷新）、auth.ts、conversation.ts、chat.ts（SSE 解析）
│   │   ├── stores/                 # authStore / conversationStore / chatStore (Zustand)
│   │   ├── pages/                  # LoginPage / RegisterPage / ChatPage
│   │   ├── components/
│   │   │   ├── Sidebar.tsx         # 会话列表 + 新建 + 重命名/删除菜单
│   │   │   ├── MessageList.tsx
│   │   │   ├── MessageItem.tsx     # Markdown 渲染
│   │   │   ├── ThinkingBlock.tsx   # 可折叠"已深度思考"
│   │   │   ├── SearchResults.tsx   # 搜索来源卡片
│   │   │   ├── ChatInput.tsx       # 输入框、发送/停止
│   │   │   └── ModelSwitch.tsx     # flash / v4-pro 切换
│   │   └── App.tsx
│   └── package.json
├── docker-compose.yml              # mysql + backend + frontend(nginx)
└── docs/
    ├── spec.md                     # 需求规格说明书
    ├── plan.md                     # 开发计划与里程碑
    └── design.md                   # 技术设计（本文档）
```

---

## 3. 数据库设计（MySQL 8.0，utf8mb4）

### 3.1 `users`
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AUTO_INCREMENT | |
| email | VARCHAR(255) UNIQUE NOT NULL | 登录名 |
| username | VARCHAR(50) NOT NULL | 显示名 |
| password_hash | VARCHAR(255) NOT NULL | bcrypt |
| created_at / updated_at | DATETIME | |

### 3.2 `conversations`
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AUTO_INCREMENT | |
| user_id | BIGINT NOT NULL, INDEX, FK→users | 归属 |
| title | VARCHAR(120) NOT NULL DEFAULT '新对话' | 可重命名 |
| model | VARCHAR(20) NOT NULL DEFAULT 'flash' | 会话最后使用的模型 |
| created_at / updated_at | DATETIME | 列表按 updated_at 倒序 |

### 3.3 `messages`
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AUTO_INCREMENT | |
| conversation_id | BIGINT NOT NULL, INDEX, FK→conversations ON DELETE CASCADE | |
| role | ENUM('user','assistant') | |
| content | MEDIUMTEXT | 回答正文 / 用户输入 |
| reasoning_content | MEDIUMTEXT NULL | 深度思考内容（思考过程） |
| model | VARCHAR(20) NULL | 生成该条回答的逻辑模型 |
| thinking_enabled | TINYINT(1) DEFAULT 0 | 是否开启深度思考 |
| search_enabled | TINYINT(1) DEFAULT 0 | 是否联网搜索 |
| search_results | JSON NULL | 搜索结果快照（标题/url/摘要），用于刷新后重显 |
| status | ENUM('done','streaming','error','stopped') DEFAULT 'done' | 流式中断标记 |
| prompt_tokens / completion_tokens | INT NULL | 用量统计（可选） |
| created_at | DATETIME | |

> 约定：权限校验全部带 `user_id` 条件（`conversations.user_id = current_user.id`），防止越权访问他人会话。

---

## 4. API 设计

统一前缀 `/api`，除 auth 外均需 `Authorization: Bearer <access_token>`。错误统一 `{ "detail": "..." }`。

### 4.1 认证
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | `{email, username, password}` → 201，自动登录返回 token |
| POST | `/api/auth/login` | `{email, password}` → `{access_token, token_type, user}` |
| POST | `/api/auth/refresh` | refresh token 换新 access token（refresh 放 httpOnly cookie） |
| POST | `/api/auth/logout` | 清 cookie |
| GET | `/api/auth/me` | 当前用户信息 |

- 密码：`bcrypt`（直接用 `bcrypt` 库，不用已停止维护的 passlib）。
- Token：JWT HS256，access 30min，refresh 7d（httpOnly + SameSite=Lax cookie）。
- 登录/注册接口加简单限流（如 slowapi，按 IP）。

### 4.2 会话管理
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/conversations?page=1&size=50` | 当前用户会话列表，按 `updated_at DESC`，返回 `{items:[{id,title,model,updated_at}], total}` |
| POST | `/api/conversations` | 新建空会话 `{title?, model?}` → 返回会话对象（也可"惰性创建"：首条消息时自动建，二选一，推荐显式建） |
| GET | `/api/conversations/{id}` | 会话详情 + 全部消息（按 created_at 升序），用于刷新恢复 |
| PATCH | `/api/conversations/{id}` | 重命名 `{title}` / 切换模型 `{model}`，二者可单独传 |
| DELETE | `/api/conversations/{id}` | 物理删除，级联删消息 → 204 |

### 4.3 对话生成（SSE）
```
POST /api/chat/completions
{
  "conversation_id": 12,
  "content": "帮我总结一下…",
  "model": "flash" | "v4-pro",
  "thinking": true | false,
  "search": true | false
}
Response: text/event-stream
```
SSE 事件序列：
```
event: message_start   data: {"user_message_id": 31, "assistant_message_id": 32}
event: search_results  data: {"results": [{"title","url","snippet"}...]}     # 仅 search=true
event: reasoning       data: {"delta": "先分析用户需求…"}                     # 仅 thinking=true
event: content         data: {"delta": "总结如下："}
event: title           data: {"conversation_id": 12, "title": "总结文档要点"}  # 首轮生成标题后推送
event: done            data: {"message_id": 32, "usage": {"prompt_tokens":..,"completion_tokens":..}}
event: error           data: {"message": "上游模型调用失败"}
```
前端停止生成 = 前端 `AbortController.abort()` 断开连接；后端捕获 `asyncio.CancelledError` 把已生成部分落库，`status='stopped'`。刷新页面时 `status='streaming'` 的历史消息一律按 `stopped` 展示。

---

## 5. 核心业务逻辑

### 5.1 深度思考
- 上游固定为 DeepSeek 官方 API（`https://api.deepseek.com`，OpenAI 兼容格式），两个逻辑模型映射：
  - `flash` → `deepseek-flash`（DeepSeek-V4.1-Flash）
  - `v4-pro` → `deepseek-v4-pro`（DeepSeek-V4-Pro）
- 两个模型都同时支持思考 / 非思考模式，通过请求体开关切换（OpenAI SDK 走 `extra_body`）：
  - 开思考：`extra_body={"thinking": {"type": "enabled"}}` + `reasoning_effort="high"`（可选 low/high/max）
  - 关思考：`extra_body={"thinking": {"type": "disabled"}}`
- 流式返回中 `delta.reasoning_content` 为思考内容（发 `reasoning` 事件），`delta.content` 为正文（发 `content` 事件）。
- 不带 `tools` 参数时，历史轮的 `reasoning_content` 不需要回传上游（传了也会被忽略），所以上下文只放 `content`。
- 思考模式下 `temperature` / `presence_penalty` / `frequency_penalty` 不生效，本项目不传这些参数。
- 前端 `ThinkingBlock` 在思考流式期间展开、正文开始后自动折叠，可手动展开；`reasoning_content` 随消息落库，刷新仍可看。

### 5.2 联网搜索（RAG 流程）
搜索服务通过 `SEARCH_PROVIDER` 配置，默认 `deepseek`：

- **`deepseek`（默认）**：调用 DeepSeek 官方 Search API `POST https://api.deepseek.com/v1/tools/search`
  （`Authorization: Bearer LLM_API_KEY`），请求体 `{query, count, need_content: false, ori_question}`，
  返回 `results[] = {title, url, snippet, summary, site_name, date, rerank_score...}`（已按相关性重排）。
  复用 DeepSeek Key，无需额外申请搜索 Key；与模型解耦，Flash 和 V4 Pro 都可使用。
  注意：DeepSeek Chat Completions 的服务端内置工具 `deepseek_web_search` 仅 `deepseek-flash` 可用，
  `deepseek-v4-pro` 会返回 400，所以统一走独立 Search API，而不是内置工具。
- **`tavily`（可选）**：调用 Tavily Search API，需要 `TAVILY_API_KEY`。

统一模型流程：
```
search=true:
  1. 调 search_service.web_search(用户原话, ori_question=用户原话)，取 top 5
     （schema 统一为 {title, url, snippet, summary, site_name, published_at}，
       snippet 用于来源卡片展示，summary 用于给模型读）
  2. 推 event: search_results 给前端（页面先展示"已搜索 N 个网页"来源卡片）
  3. 把结果拼成 system 附加上下文：
     「以下是实时联网搜索结果……在引用搜索结果的句子末尾用 [编号] 标注来源……」
     每条包含 [n] 标题（站点 / 日期）、链接、摘要（summary）
  4. 调 LLM 生成，要求用 [1][2]… 标注引用；结果快照存 messages.search_results
失败降级：搜索报错/超时时推 search_status=failed（「联网搜索暂不可用，已直接回答」），
继续无搜索回答（不中断对话）。
```

### 5.3 模型切换
- 后端只接受白名单 `Literal["flash", "v4-pro"]`；配置映射表 `MODEL_MAP`。
- 用户点切换 → 只改前端当前选择（并 `PATCH` 会话记录 `model` 字段），**不重建会话**，下一条消息即生效。历史消息保留各自生成时的 `model`。
- UI 上每个助手消息旁可展示所用模型小标签。

### 5.4 上下文与 token 控制
- 调模型时把会话历史映射为 `messages` 数组（user/assistant 的 `content`；不把 `reasoning_content` 回传上游，节省 token）。
- 超长策略：保留最近 N 轮（如 20 轮）+ 估算 token 上限（如 32k）截断，system prompt 始终在。
- 深度思考模式下注意 `reasoning_content` 仅在同轮工具调用/多轮思考场景才需回传，常规对话不回传。

### 5.5 会话标题
首条用户消息后：先立即用前 20 字本地生成占位标题，再异步用 flash 总结一个 ≤15 字标题，更新 DB 并通过 `title` 事件（或下次拉列表时）更新侧边栏。

---

## 6. 前端设计

### 6.1 页面与路由
- `/login`、`/register`：居中卡片表单，错误提示，成功后跳 `/`。
- `/`（ChatPage，需登录）：左侧边栏 + 右侧主区；未登录重定向 `/login`。
- 移动端：侧边栏抽屉化（`<768px` 隐藏，汉堡按钮打开）。

### 6.2 布局
```
┌──────────────┬────────────────────────────────────────────┐
│ [新建对话]    │                                            │
│ ───────────  │                                            │
│ 会话 A   ⋯   │           消息区（可滚动）                   │
│ 会话 B   ⋯   │  用户气泡 …                                 │
│ 会话 C   ⋯   │  [已深度思考 ▸] (灰色折叠块)                  │
│              │  [🔍 已搜索 5 个网页 ▸]                      │
│              │  助手 Markdown 正文 …                        │
│ ───────────  │                                            │
│ 用户 ▾ 退出   │  ┌──────────────────────────────┐  [⬆发送] │
└──────────────┴────────────────────────────────────────────┘
```
- 会话项 `⋯` 菜单：重命名（行内输入框，Enter 确认）、删除（确认弹窗）。
- 模型切换、深度思考、联网搜索三个控件放在输入框卡片底部工具栏（输入框内），发送/停止按钮在同一行右侧；模型下拉菜单向上弹出。"深度思考/联网搜索"为胶囊开关，状态存 localStorage。桌面端无顶栏，仅移动端保留顶部菜单栏。

### 6.3 状态管理（Zustand）
- `authStore`: user, accessToken（内存 + localStorage 持久化 refresh），login/register/logout。
- `conversationStore`: list, activeId, actions: fetchList / create / rename / remove / setModel。
- `chatStore`: messages[], streaming 状态、当前 reasoning/content 缓冲；`sendMessage()` 负责建 SSE 连接、逐 event 追加、结束后落定消息。流式文本用 `requestAnimationFrame` 节流 setState 防止高频重渲染。

### 6.4 SSE 消费
`EventSource` 只支持 GET，所以用 `fetch` + `ReadableStream` 手写解析：
```ts
const res = await fetch('/api/chat/completions', {method:'POST', headers, body, signal});
const reader = res.body!.getReader();
// 按 \n\n 切 event 块，解析 event:/data: 行，逐块 dispatch
```
`AbortController` 存到 store，点击"停止"→ `abort()`；后端捕获断开落库部分内容。用户滚动离开底部时不强制自动滚动，出现"回到底部"按钮。

### 6.5 Markdown 渲染
- `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex` + `rehype-highlight` + `rehype-sanitize`（防 XSS）。
- 代码块带语言标签 + 一键复制。
- 流式过程中 Markdown 未闭合（如 ``` 代码块）时：统一在末尾补全再渲染，或流式阶段用纯文本 + 结束后切换 Markdown（推荐前者，体验更连贯）。

---

## 7. 安全与配置

`.env`（后端）：
```
DATABASE_URL=mysql+aiomysql://root:root@127.0.0.1:3306/deepseek_chat?charset=utf8mb4
JWT_SECRET=<32 位以上随机串>
ACCESS_TOKEN_MINUTES=30
REFRESH_TOKEN_DAYS=7

LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=sk-xxx
LLM_MODEL_FLASH=deepseek-flash
LLM_MODEL_PRO=deepseek-v4-pro
LLM_REASONING_EFFORT=high        # low | high | max

SEARCH_PROVIDER=deepseek        # deepseek（默认，复用 LLM_API_KEY）| tavily
TAVILY_API_KEY=tvly-xxx         # 仅 SEARCH_PROVIDER=tavily 时需要
TAVILY_API_URL=https://api.tavily.com/search
SEARCH_TOP_K=5
```

注意点：
- MySQL 连接串 `charset=utf8mb4`；表/库默认 `utf8mb4_0900_ai_ci`。
- CORS 开发期允许 `http://localhost:5173`；生产同源部署（nginx 反代 `/api`）。
- SSE 反代：nginx 需 `proxy_buffering off;` + 后端响应头 `X-Accel-Buffering: no`、`Cache-Control: no-cache`。
- 每个会话操作校验归属；登录限流；密码 ≥ 8 位；前端错误统一 toast。
- 上游超时（httpx timeout 60s connect 10s）；上游报错推 `error` 事件并置消息 `status='error'`。

---

## 8. 开发里程碑（vibe coding 推进顺序）

| 阶段 | 内容 | 验收 |
|---|---|---|
| M0 脚手架 | 前后端初始化、自动建库建表（`init_db`）、Vite 代理打通 | 前端能调到 `/api/health` |
| M1 认证 | 注册/登录/JWT/刷新/路由守卫 | 注册→自动登录→刷新页面仍在线→退出 |
| M2 会话 CRUD | 侧边栏列表、新建、重命名、删除、切换后恢复消息 | 各操作刷新后状态一致 |
| M3 基础流式对话 | 固定 flash 模型，SSE 输出正文，落库 | 发消息→逐字出现→刷新仍在 |
| M4 深度思考 | 思考块流式+折叠+落库；开关联动模型映射 | 开/关思考输出形态正确 |
| M5 联网搜索 | 搜索服务接入、search_results 事件与来源卡片、RAG 拼装、失败降级 | 问实时问题能带来源作答 |
| M6 模型切换 | Flash / V4 Pro 切换与持久化、消息模型标签 | 同会话可混用两模型 |
| M7 打磨 | 停止生成、标题生成、Markdown/KaTeX/代码复制、错误态、响应式、限流 | 完整走查一遍 |
| M8 部署 | 生产 Dockerfile + nginx + `docker compose up` 一键起 | 全链路可用 |

建议 M1–M3 先做出"能聊的最小闭环"，之后每个阶段独立可验证。
