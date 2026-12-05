import { writeFile } from 'node:fs/promises'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('node:fs/promises', () => ({
  writeFile: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../openrouter.video-models', () => ({ videoModels: [] }))
vi.mock('../openrouter.models', () => ({
  models: [
    {
      id: 'regression/cache-reader',
      name: 'Cache reader',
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
        'strict_tool_schemas',
      ],
    },
  ],
}))

beforeEach(() => {
  vi.resetModules()
  vi.mocked(writeFile).mockClear()
})

async function convert() {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await import('../convert-openrouter-models')
    return String(vi.mocked(writeFile).mock.calls[0]?.[1])
  } finally {
    log.mockRestore()
  }
}

it('uses each normalized capability once in runtime and type metadata', async () => {
  const output = await convert()
  expect(output).toContain("supports: ['maxCompletionTokens', 'temperature']")
  expect(output).toContain(
    "[REGRESSION_CACHE_READER.id]: OpenRouterCommonOptions & Pick<OpenRouterBaseOptions,'maxCompletionTokens' | 'temperature'>;",
  )
})

it('prices a cache read without adding cache creation', async () => {
  const output = await convert()
  expect(output).toContain('cached: 1,')
  expect(output).not.toContain('cached: 6,')
})

it('omits strict schema parameters absent from SDK request options', async () => {
  const output = await convert()
  expect(output).not.toContain('strict_tool_schemas')
})
