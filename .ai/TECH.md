# Tech Direction

- 基于上游 `mihomo-party-org/clash-party`（fork，主线分支 `smart_core`，版本 2.0.5），沿用其 Electron + React + TypeScript + electron-vite + electron-builder 构建链。
- MCP 服务器：内嵌 App 主进程的 TypeScript 模块，使用 `@modelcontextprotocol/sdk` 的 Streamable HTTP（stateless），仅监听 127.0.0.1，Bearer token 鉴权；端口与 token 存 App 配置，设置页可编辑/复制。官方四个工具与既有业务工具共用一个服务器；保留原端口、密钥和工具名。
- 写入路径：只调用 App 现有函数（`patchAppConfig`、`patchControledMihomoConfig`、核心管理器、`mihomoApi` 等）；不直接读写配置文件、不直连内核写接口。
- 标准模式同时开启 DNS 覆写和 DNS 策略时，最终配置完整替换订阅的 `nameserver-policy`，空策略也清除订阅残留；任一开关关闭时保留订阅策略。本地配置仍由自身 DNS 模块管理。
- 模块边界：新增 `src/main/mcp/`（服务器与工具）；生命周期在 App 启动/退出时启停；设置页新增独立卡片，不改既有卡片逻辑。
- 新增依赖：`@modelcontextprotocol/sdk`（经 pnpm 添加，不手改 lockfile）。
- 交付：只生成 Windows NSIS 安装包，旧安装包留在 `dist/` 供回滚，不再生成免安装版；appId / 名称 / 配置目录不改（共用 `%APPDATA%\mihomo-party`，不同版本不能同时运行）。
- Windows x64 Smart 固定在上游 `1348c4d2dee81f6941443b3d8b8a78a602b3d89c`，由 `scripts/build-smart-core.mjs` 校验源码、应用 `patches/mihomo-smart/` 补丁、编译并验证后生成 sidecar；`prepare --x64` 同样走此入口，不能覆盖成未修复的上游二进制。构建缓存与便携 Go 工具链位于忽略的 `temp/`。
- Smart 换路、质量判定和目标分类只影响新连接，不关闭同目标下已有的传输；已损坏连接仍由自身错误结束。允许旧连接结束前短暂存在多个出口，不承诺强制单一 IP。保留内置目标固定和评分，不自动开启 LightGBM 或训练样本采集；旧的无效 `smartCoreStrategy` 字段启动时移除。
- Windows 的“代理优先使用无线网络”由客户端出口选择器管理，默认关闭；仅在运行配置生成时绑定节点和代理集合，原始订阅、覆写、受控配置不写入动态网卡名。UI 与 MCP 共用应用层设置入口。

已确认：fork 方案；只交付安装包、保留旧包回滚；只接 mcp-builder skill。

- 上游 2.0.5 以本地配置取代简易模式；本地 general 中已保存的设置优先，受控 general 仅补缺失项。候选编译不覆盖当前运行文件，动态出口仍只在最终运行配置生成时应用。
- 旧 MCP `operation_mode_set` 是兼容入口：`simple` 仅切入已有代理节点或订阅源的本地配置，空配置报错并保留当前订阅；`standard` 优先恢复持久化的原订阅 ID，原订阅丢失且存在多个候选时要求显式选择，不任意切换。
