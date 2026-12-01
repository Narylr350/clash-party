import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parse } from '../utils/yaml'
import { getAppConfig } from './app'

const fixture = vi.hoisted(() => ({ directory: '' }))
vi.mock('../utils/dirs', () => ({
  appConfigPath: () => path.join(fixture.directory, 'config.yaml')
}))
vi.mock('../utils/template', () => ({
  defaultConfig: { mcpToken: 'fixture-token', maxLogFileSize: 8, yamlMaxAliasCount: 100 }
}))
vi.mock('../utils/logFile', () => ({
  normalizeMaxLogFileSizeMB: (value: number) => value,
  setCoreLogDisabled: vi.fn(),
  setGlobalMaxLogFileSizeMB: vi.fn()
}))
vi.mock('../utils/logger', () => ({ setAppLogDisabled: vi.fn() }))

beforeEach(() => {
  fixture.directory = mkdtempSync(path.join(tmpdir(), 'clash-app-migration-'))
})
afterEach(() => rmSync(fixture.directory, { recursive: true }))

it('removes the unsupported Smart strategy without changing effective Smart settings', async () => {
  const file = path.join(fixture.directory, 'config.yaml')
  writeFileSync(
    file,
    JSON.stringify({
      smartCoreStrategy: 'sticky-sessions',
      smartCoreUseLightGBM: false,
      smartCoreCollectData: false,
      preferWirelessForProxy: true,
      mcpToken: 'existing-fixture-token'
    })
  )
  const config = await getAppConfig(true)
  expect(config).not.toHaveProperty('smartCoreStrategy')
  expect(config.smartCoreUseLightGBM).toBe(false)
  expect(config.smartCoreCollectData).toBe(false)
  expect(config.preferWirelessForProxy).toBe(true)
  expect(config.mcpToken).toBe('existing-fixture-token')
  expect(parse(readFileSync(file, 'utf8'))).not.toHaveProperty('smartCoreStrategy')
})
