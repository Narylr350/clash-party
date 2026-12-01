import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

// 只向本机目标转发；节点 A 的既有连接不故障，只拒绝后续 CONNECT。
export async function checkSmartConnections(binary, { expectDisconnect = false } = {}) {
  const directory = path.resolve('temp', `smart-regression-${randomUUID()}`)
  fs.mkdirSync(directory, { recursive: true })
  const sockets = new Set()
  const servers = []
  const secret = randomUUID()
  let core, stream, timer
  let failA = false
  let acceptedB = 0
  let bytes = 0
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const listen = async (server) => {
    servers.push(server)
    server.on('connection', (socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    return server.address().port
  }
  const port = async () => {
    const server = net.createServer()
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const value = server.address().port
    await new Promise((resolve) => server.close(resolve))
    return value
  }
  try {
    const target = await listen(
      http.createServer((request, response) => {
        if (request.url !== '/stream') return response.end('ok')
        response.writeHead(200)
        response.write('start\n')
        timer = setInterval(() => response.write('still-streaming\n'), 80)
        response.on('close', () => clearInterval(timer))
      })
    )
    const proxy = (name) => {
      const server = http.createServer((_, response) => response.writeHead(405).end())
      server.on('connect', (request, client, head) => {
        if ((name === 'A' && failA) || request.url !== `127.0.0.1:${target}`) {
          client.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n')
          return
        }
        if (name === 'B') acceptedB++
        const upstream = net.connect(target, '127.0.0.1')
        sockets.add(upstream)
        upstream.on('close', () => sockets.delete(upstream))
        upstream.on('error', () => client.destroy())
        client.on('error', () => upstream.destroy())
        client.on('close', () => upstream.destroy())
        upstream.once('connect', () => {
          client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
          if (head.length) upstream.write(head)
          client.pipe(upstream)
          upstream.pipe(client)
        })
      })
      return server
    }
    const a = await listen(proxy('A'))
    const b = await listen(proxy('B'))
    const mixed = await port()
    const controller = await port()
    const config = {
      'mixed-port': mixed,
      'external-controller': `127.0.0.1:${controller}`,
      secret,
      'bind-address': '127.0.0.1',
      'allow-lan': false,
      ipv6: false,
      proxies: [
        { name: 'A', type: 'http', server: '127.0.0.1', port: a },
        { name: 'B', type: 'http', server: '127.0.0.1', port: b }
      ],
      'proxy-groups': [
        {
          name: 'FixtureSmart',
          type: 'smart',
          proxies: ['A', 'B'],
          url: `http://127.0.0.1:${target}/health`,
          uselightgbm: false,
          collectdata: false
        }
      ],
      rules: ['MATCH,FixtureSmart']
    }
    const file = path.join(directory, 'config.json')
    fs.writeFileSync(file, JSON.stringify(config))
    core = spawn(binary, ['-d', directory, '-f', file], {
      windowsHide: true,
      stdio: 'ignore'
    })
    const api = async (endpoint) =>
      (
        await fetch(`http://127.0.0.1:${controller}${endpoint}`, {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(2000)
        })
      ).json()
    let ready = false
    for (let i = 0; i < 50; i++) {
      try {
        await api('/version')
        ready = true
        break
      } catch {
        if (core.exitCode !== null) break
        await sleep(100)
      }
    }
    assert.ok(ready, 'isolated core must start')
    const open = (endpoint) => {
      const socket = net.connect(mixed, '127.0.0.1')
      socket.on('error', () => {})
      socket.once('connect', () =>
        socket.write(
          `GET http://127.0.0.1:${target}${endpoint} HTTP/1.1\r\nHost: 127.0.0.1:${target}\r\nConnection: close\r\n\r\n`
        )
      )
      return socket
    }
    stream = open('/stream')
    stream.on('data', (data) => (bytes += data.length))
    await sleep(700)
    const connections = await api('/connections')
    assert.ok(connections.connections.some((connection) => connection.chains.includes('A')))
    assert.ok(bytes > 0 && !stream.destroyed, 'initial transfer must be healthy')
    const before = bytes
    failA = true
    for (let i = 0; i < 3; i++) {
      await sleep(450)
      const result = await new Promise((resolve) => {
        const socket = open('/fast')
        let data = ''
        socket.on('data', (chunk) => (data += chunk.toString()))
        socket.once('close', () => resolve(data))
        setTimeout(() => {
          socket.destroy()
          resolve(data)
        }, 2200).unref()
      })
      assert.match(result, /^HTTP\/1\.1 200/, 'new requests must recover on B')
    }
    await sleep(300)
    assert.ok(acceptedB > 0, 'the fallback node must actually be used')
    assert.equal(
      stream.destroyed,
      expectDisconnect,
      'routing changes must not close healthy transfers'
    )
    if (!expectDisconnect) assert.ok(bytes > before, 'old transfer must continue receiving data')
    return { oldConnectionPreserved: !stream.destroyed, fallbackUsed: true }
  } finally {
    clearInterval(timer)
    stream?.destroy()
    for (const socket of sockets) socket.destroy()
    if (core && core.exitCode === null) {
      core.kill()
      await new Promise((resolve) => {
        core.once('exit', resolve)
        setTimeout(resolve, 3000).unref()
      })
    }
    for (const server of servers) await new Promise((resolve) => server.close(resolve))
    // 缓存目录由构建缓存统一清理；不在这里递归删除路径。
    const file = path.join(directory, 'config.json')
    if (fs.existsSync(file)) fs.unlinkSync(file)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await checkSmartConnections(path.resolve(process.argv[2]), {
    expectDisconnect: process.argv.includes('--expect-disconnect')
  })
  console.log(JSON.stringify(result))
}
