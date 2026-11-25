import { beforeEach, expect, it, vi } from 'vitest'
import { setOperationMode } from './legacyMode'

const mocks = vi.hoisted(() => ({
  change: vi.fn(),
  config: vi.fn(),
  item: vi.fn(),
  ensure: vi.fn(),
  preview: vi.fn(),
  patch: vi.fn(),
  current: 'subscription',
  previous: undefined as string | undefined,
  items: [] as { id: string; type: string }[]
}))
vi.mock('../config/profile', () => ({
  changeCurrentProfile: mocks.change,
  getProfileConfig: mocks.config,
  getProfileItem: mocks.item,
  ensureLocalProfileItem: mocks.ensure
}))
vi.mock('../config/app', () => ({
  getAppConfig: async () => ({ mcpStandardProfileId: mocks.previous }),
  patchAppConfig: mocks.patch
}))
vi.mock('../local/service', () => ({ compileLocalRuntime: mocks.preview }))
beforeEach(() => {
  vi.resetAllMocks()
  mocks.current = 'subscription'
  mocks.previous = undefined
  mocks.items = [
    { id: 'local', type: 'local' },
    { id: 'subscription', type: 'remote' }
  ]
  mocks.ensure.mockResolvedValue({ id: 'local', type: 'local' })
  mocks.config.mockImplementation(async () => ({ current: mocks.current, items: mocks.items }))
  mocks.item.mockImplementation(async (id: string) => mocks.items.find((item) => item.id === id))
  mocks.change.mockImplementation(async (id: string) => {
    mocks.current = id
  })
  mocks.patch.mockImplementation(async (patch: { mcpStandardProfileId?: string }) => {
    mocks.previous = patch.mcpStandardProfileId
  })
  mocks.preview.mockResolvedValue({ errors: [], yaml: 'proxy-providers: {airport: {type: http}}' })
})
it('maps legacy simple mode to a configured local profile and remembers the subscription', async () => {
  await setOperationMode('simple')
  expect(mocks.ensure).toHaveBeenCalledOnce()
  expect(mocks.change).toHaveBeenCalledWith('local')
  expect(mocks.previous).toBe('subscription')
})
it('rejects an empty local profile without switching or altering app settings', async () => {
  mocks.preview.mockResolvedValue({ errors: [], yaml: 'proxies: []' })
  await expect(setOperationMode('simple')).rejects.toThrow('请先在应用中导入')
  expect(mocks.change).not.toHaveBeenCalled()
  expect(mocks.patch).not.toHaveBeenCalled()
  expect(mocks.ensure).not.toHaveBeenCalled()
})
it('rejects invalid local configurations before switching', async () => {
  mocks.preview.mockResolvedValue({ errors: ['invalid fixture'], yaml: '' })
  await expect(setOperationMode('simple')).rejects.toThrow('invalid fixture')
  expect(mocks.change).not.toHaveBeenCalled()
})
it('restores the actual previous subscription instead of the first item', async () => {
  mocks.items.push({ id: 'second', type: 'remote' })
  mocks.current = 'second'
  await setOperationMode('simple')
  await setOperationMode('standard')
  expect(mocks.change.mock.calls).toEqual([['local'], ['second']])
})
it('uses a persisted subscription choice after local mode was already active', async () => {
  mocks.items.push({ id: 'second', type: 'remote' })
  mocks.current = 'local'
  mocks.previous = 'second'
  await setOperationMode('standard')
  expect(mocks.change).toHaveBeenCalledWith('second')
})
it('allows an unambiguous standard profile when no saved choice exists', async () => {
  mocks.current = 'local'
  await setOperationMode('standard')
  expect(mocks.change).toHaveBeenCalledWith('subscription')
})
it('does not choose an arbitrary subscription when the saved one is missing', async () => {
  mocks.current = 'local'
  mocks.previous = 'deleted'
  mocks.items.push({ id: 'second', type: 'remote' })
  await expect(setOperationMode('standard')).rejects.toThrow('profile_switch')
  expect(mocks.change).not.toHaveBeenCalled()
})
it('does not switch an already active standard profile or configured local profile', async () => {
  await setOperationMode('standard')
  mocks.current = 'local'
  await setOperationMode('simple')
  expect(mocks.change).not.toHaveBeenCalled()
  expect(mocks.preview).not.toHaveBeenCalled()
})
