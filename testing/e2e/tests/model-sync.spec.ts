import { execFile } from 'node:child_process'
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'

const repoRoot = resolve(import.meta.dirname, '../../..')
const tsx = pathToFileURL(
  createRequire(join(repoRoot, 'package.json')).resolve('tsx'),
).href
const run = promisify(execFile)

async function createWorkspace() {
  const workspace = await mkdtemp(join(tmpdir(), 'ai-model-sync-e2e-'))
  await writeFile(join(workspace, 'package.json'), '{"type":"module"}')
  for (const file of [
    'scripts/convert-openrouter-models.ts',
    'scripts/fetch-lovable-gateway-models.ts',
    'scripts/openrouter.models.ts',
    'scripts/openrouter.video-models.ts',
    'scripts/model-sync/ids.ts',
  ]) {
    await mkdir(dirname(join(workspace, file)), { recursive: true })
    await copyFile(join(repoRoot, file), join(workspace, file))
  }
  return workspace
}

test('model sync writes unique capabilities and cache-read prices to a usable catalog', async () => {
  const workspace = await createWorkspace()
  try {
    await mkdir(join(workspace, 'packages/ai-openrouter/src'), {
      recursive: true,
    })
    await writeFile(
      join(workspace, 'scripts/openrouter.models.json'),
      JSON.stringify([
        {
          id: 'regression/cache-reader',
          name: 'Cache reader',
          context_length: 4096,
          architecture: {
            input_modalities: ['text'],
            output_modalities: ['text'],
          },
          top_provider: {},
          pricing: {
            prompt: '0.000004',
            completion: '0.000009',
            input_cache_read: '0.000001',
            input_cache_write: '0.000005',
          },
          supported_parameters: [
            'max_tokens',
            'max_completion_tokens',
            'temperature',
            'temperature',
          ],
        },
      ]),
    )
    await writeFile(
      join(workspace, 'scripts/openrouter.video-models.json'),
      '[]',
    )
    await run(
      process.execPath,
      ['--import', tsx, 'scripts/convert-openrouter-models.ts'],
      { cwd: workspace },
    )
    const catalog = join(workspace, 'packages/ai-openrouter/src/model-meta.ts')
    const { stdout } = await run(
      process.execPath,
      [
        '--import',
        tsx,
        '--input-type=module',
        '--eval',
        `const { OPENROUTER_CHAT_MODELS: models } = await import(${JSON.stringify(pathToFileURL(catalog).href)});
console.log(JSON.stringify(models));`,
      ],
      { cwd: workspace },
    )
    expect(JSON.parse(stdout)).toEqual([
      'regression/cache-reader',
      'openrouter/auto',
    ])
    const generated = await readFile(catalog, 'utf8')
    expect(generated).toContain(
      "supports: ['maxCompletionTokens', 'temperature']",
    )
    expect(generated).toContain('cached: 1,')
    expect(generated).toContain(
      "[REGRESSION_CACHE_READER.id]: OpenRouterCommonOptions & Pick<OpenRouterBaseOptions,'maxCompletionTokens' | 'temperature'>;",
    )
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('native model sync preserves curated metadata through a real CLI roundtrip', async () => {
  const workspace = await createWorkspace()
  const metadataFiles = ['openai', 'anthropic', 'gemini', 'grok'].map(
    (provider) => 'packages/ai-' + provider + '/src/model-meta.ts',
  )
  try {
    for (const file of [
      'scripts/sync-provider-models.ts',
      'scripts/model-sync/native-insert.ts',
      'scripts/model-sync/provider-supports.ts',
      'scripts/openrouter.models.json',
      'scripts/.sync-models-last-run',
      ...metadataFiles,
    ]) {
      await mkdir(dirname(join(workspace, file)), { recursive: true })
      await copyFile(join(repoRoot, file), join(workspace, file))
    }
    await mkdir(join(workspace, '.changeset'))
    const before = await Promise.all(
      metadataFiles.map((file) => readFile(join(workspace, file), 'utf8')),
    )
    await run(
      process.execPath,
      ['--import', tsx, 'scripts/sync-provider-models.ts'],
      { cwd: workspace },
    )
    const after = await Promise.all(
      metadataFiles.map((file) => readFile(join(workspace, file), 'utf8')),
    )
    expect(after).toEqual(before)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('model sync fetches Veo metadata and persists retention without changing other data', async () => {
  const workspace = await createWorkspace()
  const models = [
    ...['google/veo-3.1', 'google/veo-3.1-fast', 'google/veo-3.1-lite'].map(
      (id) => ({
        id,
        context_window: 4096,
        data_retention_by_surface: { videos: 'zero', responses: 'zero' },
      }),
    ),
    { id: 'other/video', data_retention_by_surface: { videos: 'zero' } },
  ]
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: models }))
  })
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('The model fixture server did not bind a TCP port')
    }
    const preload = join(workspace, 'fixture-fetch.mjs')
    await writeFile(
      preload,
      `const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (input !== 'https://ai.gateway.lovable.dev/v1/models') throw new Error('Unexpected model endpoint');
  return realFetch('http://127.0.0.1:${address.port}/v1/models', init);
};`,
    )
    await run(
      process.execPath,
      [
        '--import',
        tsx,
        '--import',
        pathToFileURL(preload).href,
        'scripts/fetch-lovable-gateway-models.ts',
      ],
      { cwd: workspace },
    )
    const output = JSON.parse(
      await readFile(
        join(workspace, 'scripts/lovable-gateway.models.json'),
        'utf8',
      ),
    )
    expect(output).toEqual([
      ...models.slice(0, 3).map((model) => ({
        ...model,
        data_retention_by_surface: {
          videos: 'provider_retained',
          responses: 'zero',
        },
      })),
      models[3],
    ])
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(workspace, { recursive: true, force: true })
  }
})
