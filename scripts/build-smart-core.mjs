import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { checkSmartConnections } from './smart-core-regression.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const temp = path.join(root, 'temp')
export const SMART_CORE_VERSION = 'alpha-smart-1348c4d-keepalive1'
const commit = '1348c4d2dee81f6941443b3d8b8a78a602b3d89c'
const sourceHash = '4c9c564542e643864a7a35700b53d6692b65e76d60e71a52a38e95ee6f2387a0'
const goHash = '178ab98950ac69ab25069307dc6ade79f3816e414cce95b4da166a115cde1e7e'

async function archive(url, file, expectedHash) {
  const target = path.join(temp, file)
  if (!fs.existsSync(target)) {
    const response = await fetch(url, { signal: AbortSignal.timeout(240000) })
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`)
    fs.writeFileSync(target, Buffer.from(await response.arrayBuffer()))
  }
  const bytes = fs.readFileSync(target)
  if (createHash('sha256').update(bytes).digest('hex') !== expectedHash) {
    throw new Error(`Archive checksum mismatch: ${file}`)
  }
  return new AdmZip(bytes)
}

// Windows x64 定制内核固定源码和补丁；prepare 不得重新下载未修复的上游二进制。
export async function buildSmartCore() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('The patched Smart core build supports Windows x64 only')
  }
  fs.mkdirSync(temp, { recursive: true })
  const sourceZip = await archive(
    `https://codeload.github.com/vernesong/mihomo/zip/${commit}`,
    'smart-source.zip',
    sourceHash
  )
  sourceZip.extractAllTo(temp, true)
  const source = path.join(temp, `mihomo-${commit}`)
  const patch = path.join(root, 'patches/mihomo-smart/keep-established-connections.patch')
  execFileSync('git', ['init', '--quiet'], { cwd: source, windowsHide: true })
  execFileSync('git', ['apply', '--unidiff-zero', '--check', patch], {
    cwd: source,
    windowsHide: true
  })
  execFileSync('git', ['apply', '--unidiff-zero', patch], { cwd: source, windowsHide: true })

  let go = process.env.GO_BINARY
  if (!go) {
    go = path.join(temp, 'go/bin/go.exe')
    if (!fs.existsSync(go)) {
      const sdk = await archive(
        'https://dl.google.com/go/go1.27.4.windows-amd64.zip',
        'go-toolchain.zip',
        goHash
      )
      sdk.extractAllTo(temp, true)
    }
  }
  const env = {
    ...process.env,
    CGO_ENABLED: '0',
    GOOS: 'windows',
    GOARCH: 'amd64',
    GOAMD64: 'v2',
    GOTOOLCHAIN: 'local',
    GOMODCACHE: path.join(temp, 'go-mod-cache'),
    GOCACHE: path.join(temp, 'go-build-cache'),
    SKIP_INTEROP_TEST: '1'
  }
  const run = (args) =>
    execFileSync(go, args, { cwd: source, env, windowsHide: true, stdio: 'inherit' })
  run(['test', '-tags', 'with_gvisor', './adapter/outboundgroup', './component/smart/...'])
  const staged = path.join(temp, 'mihomo-smart-patched.exe')
  run([
    'build',
    '-tags',
    'with_gvisor',
    '-trimpath',
    '-ldflags',
    `-X github.com/metacubex/mihomo/constant.Version=${SMART_CORE_VERSION} -s -w`,
    '-o',
    staged
  ])
  const version = execFileSync(staged, ['-v'], { encoding: 'utf8', windowsHide: true })
  if (!version.includes(SMART_CORE_VERSION)) throw new Error('Patched core version mismatch')
  await checkSmartConnections(staged)
  const target = path.join(root, 'extra/sidecar/mihomo-smart.exe')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(staged, `${target}.pending`)
  fs.renameSync(`${target}.pending`, target)
  console.log(`Built and verified ${SMART_CORE_VERSION}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildSmartCore()
}
