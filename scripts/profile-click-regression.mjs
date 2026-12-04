import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import http from 'node:http'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(
  require.resolve('esbuild', { paths: [path.dirname(require.resolve('vite'))] })
)

const root = process.cwd()
const source = fs.readFileSync(
  process.env.PROFILE_PAGE_SOURCE || 'src/renderer/src/pages/profiles.tsx',
  'utf8'
)
const ast = ts.createSourceFile(
  'profiles.tsx',
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX
)
let sensors
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'sensors') {
    sensors = node.initializer.getText(ast)
  }
  ts.forEachChild(node, visit)
}
visit(ast)
assert.ok(sensors, 'test must use the actual subscription page sensor configuration')

const noComponent = 'export default function Stub(){return null}'
const mocks = new Map([
  [
    '@renderer/hooks/use-profile-config',
    'export const useProfileConfig=()=>({changeCurrentProfile:async()=>true})'
  ],
  [
    '@renderer/hooks/use-app-config',
    'export const useAppConfig=()=>({appConfig:{},patchAppConfig:async()=>{}})'
  ],
  [
    '@renderer/utils/ipc',
    'export const exportLocalConfig=async()=>({}); export const getProfileStr=async()=>""; export const openFile=async()=>{}; export const setProfileStr=async()=>{}; export const updatePluginProfile=async()=>{};'
  ],
  ['@renderer/utils/error-display', 'export const showError=async()=>{}'],
  ['@renderer/components/base/toast', 'export const toast={success(){},error(){}}'],
  ['@renderer/utils/dayjs', 'export default ()=>({fromNow:()=>"recent"})'],
  ['react-i18next', 'export const useTranslation=()=>({t:(key)=>key})']
])
const fixture = `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {DndContext,PointerSensor,useSensor,useSensors} from '@dnd-kit/core';
import {SortableContext} from '@dnd-kit/sortable';
import ProfileItem from './src/renderer/src/components/profiles/profile-item.tsx';
window.results={selected:'Airport',changes:[],refreshes:0,drags:0};
function App(){
 const [current,setCurrent]=useState('Airport'); const sensors=${sensors};
 return <DndContext sensors={sensors} onDragEnd={()=>window.results.drags++}>
 <SortableContext items={['Airport','Private']}><div style={{display:'grid',gap:20,width:600}}>
 {['Airport','Private'].map(id=><ProfileItem key={id} info={{id,name:id,type:'remote',updated:0}}
 isCurrent={current===id} onPress={async()=>{setCurrent(id);window.results.selected=id;window.results.changes.push(id)}}
 addProfileItem={async()=>{window.results.refreshes++}} removeProfileItem={async()=>{}}
 mutateProfileConfig={()=>{}} updateProfileItem={async()=>{}} />)}
 </div></SortableContext></DndContext>
}createRoot(document.getElementById('root')).render(<App/>);
`
const bundle = await build({
  stdin: { contents: fixture, resolveDir: root, loader: 'tsx' },
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'fixture-mocks',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path: id, importer }) => {
          if (mocks.has(id)) return { path: id, namespace: 'fixture' }
          if (
            importer.replaceAll('\\', '/').endsWith('/components/profiles/profile-item.tsx') &&
            /edit-|qr-code-modal|local-nodes|base-confirm-modal/.test(id)
          )
            return { path: 'empty', namespace: 'fixture' }
          if (id.startsWith('@renderer/')) {
            const base = path.join(root, 'src/renderer/src', id.slice(10))
            const file = ['', '.ts', '.tsx', '.js', '/index.ts']
              .map((s) => base + s)
              .find((f) => fs.existsSync(f) && fs.statSync(f).isFile())
            if (file) return { path: file }
          }
        })
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path: id }) => ({
          contents: id === 'empty' ? noComponent : mocks.get(id),
          loader: 'js'
        }))
      }
    }
  ]
})
const server = http.createServer((request, response) => {
  if (request.url === '/entry.js') {
    response.setHeader('Content-Type', 'text/javascript')
    response.end(bundle.outputFiles[0].text)
  } else {
    response.setHeader('Content-Type', 'text/html')
    response.end('<html><body><div id="root"></div><script src="/entry.js"></script></body></html>')
  }
})
let browser
try {
  const { chromium } = await import(
    process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright'
  )
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM
  })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error('Fixture error: ' + error.message)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') console.error(message.text())
  })
  page.setDefaultTimeout(12000)
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`)
  const privateTitle = page.getByRole('heading', { name: 'Private', exact: true })
  await privateTitle.waitFor()
  for (const name of ['Private', 'Airport', 'Private']) {
    await page.getByRole('heading', { name, exact: true }).click({ delay: 80 })
    assert.equal(
      await page.evaluate(() => window.results.selected),
      name,
      'click must switch subscription'
    )
  }
  assert.equal(
    await page.evaluate(() => window.results.drags),
    0,
    'ordinary clicks must not start drag sorting'
  )
  const titleBox = await privateTitle.boundingBox()
  await page.mouse.move(titleBox.x + 10, titleBox.y + 10)
  await page.mouse.down()
  await page.mouse.move(titleBox.x + 12, titleBox.y + 11)
  await page.mouse.up()
  assert.equal(
    await page.evaluate(() => window.results.drags),
    0,
    'minor pointer jitter must not start sorting'
  )
  const changesBeforeRefresh = await page.evaluate(() => window.results.changes.length)
  await page.getByRole('button', { name: 'common.refresh', exact: true }).last().click()
  assert.equal(await page.evaluate(() => window.results.refreshes), 1)
  assert.equal(
    await page.evaluate(() => window.results.changes.length),
    changesBeforeRefresh,
    'refresh must not select a profile'
  )
  const box = await privateTitle.boundingBox()
  await page.mouse.move(box.x + 15, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 15, box.y - 80, { steps: 12 })
  await page.mouse.up()
  assert.equal(
    await page.evaluate(() => window.results.drags),
    1,
    'drag sorting must remain functional'
  )
  assert.equal(
    await page.evaluate(() => window.results.changes.length),
    changesBeforeRefresh,
    'drag must not select a profile'
  )
  assert.deepEqual(errors, [])
  console.log('PASS real ProfileItem: round-trip clicks, refresh isolation, drag sorting')
} finally {
  await browser?.close()
  await new Promise((resolve) => server.close(resolve))
}
