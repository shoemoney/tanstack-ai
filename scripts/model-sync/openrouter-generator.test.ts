import { describe, expect, it, vi } from 'vitest'

vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  writeFile: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../openrouter.models', () => ({
  models: [
    {
      id: 'example/cache-model',
      name: 'Cache model',
      architecture: {
        input_modalities: ['text'],
        output_modalities: ['text'],
      },
      pricing: {
        prompt: '0.000002',
        completion: '0.000006',
        input_cache_read: '0.0000005',
        input_cache_write: '0.0000025',
      },
      top_provider: {},
      supported_parameters: [
        'max_tokens',
        'max_completion_tokens',
        'seed',
        'seed',
        'tools',
      ],
    },
    {
      id: 'example/write-only',
      name: 'Write-only cache',
      architecture: {
        input_modalities: ['text'],
        output_modalities: ['text'],
      },
      pricing: {
        prompt: '0.000002',
        completion: '0.000006',
        input_cache_write: '0.0000025',
      },
      top_provider: {},
    },
  ],
}))

vi.mock('../openrouter.video-models', () => ({ videoModels: [] }))

describe('OpenRouter catalog conversion', () => {
  async function generate() {
    vi.resetModules()
    const { writeFile } = await import('node:fs/promises')
    vi.mocked(writeFile).mockClear()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await import('../convert-openrouter-models')
      return String(vi.mocked(writeFile).mock.calls[0]?.[1])
    } finally {
      log.mockRestore()
    }
  }

  it('emits normalized capabilities once in runtime and option metadata', async () => {
    const output = await generate()
    expect(output).toContain("supports: ['maxCompletionTokens', 'seed']")
    expect(output).toContain("'maxCompletionTokens' | 'seed'")
    expect(output).not.toContain(
      "'maxCompletionTokens' | 'maxCompletionTokens'",
    )
  })

  it('uses cache-read pricing without charging for cache writes', async () => {
    const output = await generate()
    expect(output).toContain('cached: 0.5,')
    expect(output).not.toContain('cached: 3,')
    expect(output).not.toContain('cached: 2.5,')
  })
})
