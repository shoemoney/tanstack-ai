import { writeFile } from 'node:fs/promises'
import { expect, it, vi } from 'vitest'

vi.mock('node:fs/promises', () => ({
  writeFile: vi.fn().mockResolvedValue(undefined),
}))

it('normalizes Veo retention while preserving other gateway metadata', async () => {
  const models = [
    ...['google/veo-3.1', 'google/veo-3.1-fast', 'google/veo-3.1-lite'].map(
      (id) => ({
        id,
        data_retention_by_surface: { videos: 'zero', responses: 'zero' },
        context_window: 0,
      }),
    ),
    { id: 'other/video', data_retention_by_surface: { videos: 'zero' } },
  ]
  const baseline = structuredClone(models)
  vi.stubGlobal('fetch', async () => ({
    ok: true,
    json: async () => ({ data: models }),
  }))
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await import('../fetch-lovable-gateway-models')
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalledOnce())
    const output = JSON.parse(String(vi.mocked(writeFile).mock.calls[0]?.[1]))
    expect(output).toEqual([
      ...baseline.slice(0, 3).map((model) => ({
        ...model,
        data_retention_by_surface: {
          videos: 'provider_retained',
          responses: 'zero',
        },
      })),
      baseline[3],
    ])
  } finally {
    log.mockRestore()
    vi.unstubAllGlobals()
  }
})
