import { getAppConfig, patchAppConfig } from '../config/app'
import {
  changeCurrentProfile,
  ensureLocalProfileItem,
  getProfileConfig,
  getProfileItem
} from '../config/profile'
import { compileLocalRuntime } from '../local/service'
import { isLocalProfile } from '../../shared/local-config'
import { parse } from '../utils/yaml'
import { WriteQueue } from '../utils/safeFile'

const queue = new WriteQueue()

// 旧模式名映射到本地配置；不擅自生成空直连配置，也不任意更换原订阅。
export async function setOperationMode(mode: 'standard' | 'simple'): Promise<void> {
  await queue.run(async () => {
    const { current, items } = await getProfileConfig()
    const active = await getProfileItem(current)
    if (mode === 'simple') {
      if (isLocalProfile(active)) return
      const preview = await compileLocalRuntime()
      if (preview.errors.length) throw new Error(preview.errors.join('\n'))
      const config = parse<Partial<IMihomoConfig>>(preview.yaml)
      if (!config.proxies?.length && !Object.keys(config['proxy-providers'] ?? {}).length) {
        throw new Error('本地配置没有代理节点或订阅源，请先在应用中导入；当前订阅未切换')
      }
      const local = await ensureLocalProfileItem()
      await patchAppConfig({ mcpStandardProfileId: current })
      await changeCurrentProfile(local.id)
      return
    }
    if (!isLocalProfile(active)) return
    const { mcpStandardProfileId } = await getAppConfig()
    const candidates = items.filter((item) => !isLocalProfile(item))
    const target =
      candidates.find((item) => item.id === mcpStandardProfileId) ??
      (candidates.length === 1 ? candidates[0] : undefined)
    if (!target) throw new Error('无法确定原标准订阅，请先导入订阅或使用 profile_switch 明确选择')
    await changeCurrentProfile(target.id)
  })
}
