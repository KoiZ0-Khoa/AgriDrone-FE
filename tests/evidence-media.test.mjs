import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

// Đặt tên ảnh minh chứng theo loại BE trả (evidenceMedia), giữ thứ tự của evidenceMediaIds.
const source = ts.transpileModule(readFileSync(new URL('../src/features/surveys/evidenceMedia.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
const media = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

test('labels follow the media role and number repeated roles', () => {
  const roles = media.evidenceMediaRoles(
    [{ mediaAssetId: 'A', role: 'crop_image' }, { mediaAssetId: 'b', role: 'annotated_image' }],
    [{ mediaAssetId: 'c', role: 'source_image' }, { mediaAssetId: 'd', role: 'source_image' }, { mediaAssetId: 'a', role: 'source_image' }],
  )
  assert.deepEqual(media.evidenceMediaLabels(['a', 'b', 'c', 'd'], roles), ['Ảnh cắt vùng bệnh', 'Ảnh khoanh vùng', 'Ảnh gốc 1', 'Ảnh gốc 2'])
})

test('falls back to numbered labels when BE has not sent roles', () => {
  assert.deepEqual(media.evidenceMediaLabels(['x', 'y'], media.evidenceMediaRoles(undefined, null)), ['Ảnh minh chứng 1', 'Ảnh minh chứng 2'])
  assert.deepEqual(media.evidenceMediaLabels(['x', 'y'], media.evidenceMediaRoles([{ mediaAssetId: 'y', role: 'other' }])), ['Ảnh minh chứng 1', 'Ảnh minh chứng 2'])
})
