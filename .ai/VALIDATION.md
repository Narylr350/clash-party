# Validation

- 提交前（仓库 hook 同款）：`pnpm run format:check && pnpm run lint:check && pnpm run typecheck`。
- 订阅卡片点击回归：`node scripts/profile-click-regression.mjs` 在隔离 Chromium 中加载真实卡片组件，使用 TypeScript AST 读取订阅页实际拖拽配置，验证往返切换、轻微移动、刷新不选中和拖拽不误选。可通过 `PLAYWRIGHT_MODULE` 指定已安装的 Playwright 入口，通过 `PLAYWRIGHT_CHROMIUM` 指定隔离测试 Chromium；不使用正式订阅或核心。安装后仍需通过客户端界面实际往返切换验收。
- Smart 原生回归：`node scripts/build-smart-core.mjs` 执行相关 Go 测试与 `scripts/smart-core-regression.mjs`；隔离节点 A 的已有流正常，只拒绝新连接，要求新请求成功回退到 B，A 上旧流仍继续收到数据。反例可对旧二进制运行回归并加 `--expect-disconnect`。不使用真实订阅、不启用 TUN，不代替用户安装后的下载和长会话验收。
- DNS 策略回归：开启覆写时清除订阅残留，覆盖空策略、订阅刷新和开关关闭；确认不改变原始订阅、流量规则和代理组。运行中通过 App MCP 应用后，分别验证国内外真实解析及 HTTPS 请求，不能仅检查 Fake-IP 返回速度。
- 构建：`pnpm prepare --x64 && pnpm build:win --x64` 只产出 setup 安装包，不再生成 7z 免安装版；保留 `dist/` 中的旧安装包。冒烟测试仍可用 `win-unpacked` 下的 `PORTABLE` 标记隔离数据目录，避免触碰真实配置。
- MCP 功能：opencode 侧能列出并调用工具；只读工具返回与 App UI 一致的数据；写工具改动后 App UI 同步、重启内核后设置保留（持久化闭环）。
- MCP 联调（隔离实例）：关闭官方版 → 在 `dist/win-unpacked` 放 `PORTABLE` 标记启动 → 从隔离 `data/config.yaml` 读 `mcpToken` → `curl` 依次 initialize / tools/list / tools/call（先只读，再写操作）→ 验证隔离配置写入且 UI 同步 → 退出实例。
- opencode 接入：日常运行版确定后，用其 `mcpToken` 注册 remote MCP（设置页 MCP 卡片可复制配置）；token 随配置目录变化，切换后需更新。
- 回归：MCP 关闭时 App 行为与官方版一致（不崩、日志无新增报错）。
- 无线优先：自动化覆盖物理网卡筛选、连续观察、回退与恢复等待、取消、候选校验、应用/回滚失败、标准/本地配置生成、MCP 入口和多出口 TUN 防护。内核 `-t` 仅证明配置可解析；安装后还需实测双网卡代理/直连出口、无线断开回退与仅无线兜底，不得用单元测试或单次 HTTP 成功替代。实机验收前保持默认关闭并准备通过 UI 关闭开关恢复原配置。
- 环境规则：构建依赖 GitHub（走代理）；自编译版与官方版共用配置目录，**绝不能与官方版同时运行**——自编译版启动时会检测到官方高权限内核，按其设计停掉内核并提权重启；测试/联调前必须关闭官方版，或与用户确认后再开。

- 2.0.5 升级回归：验证旧简易配置迁移、本地 general 设置保存后读取与编译一致、候选编译不覆盖活跃配置；旧 MCP 模式别名不能切入空直连配置，返回标准模式应恢复原订阅。
- MCP 协议回归使用隔离随机本机端口和测试密钥，验证官方/既有工具共存、HTTP 鉴权与配置端口保留；不使用运行实例的真实密钥或监听端口。
