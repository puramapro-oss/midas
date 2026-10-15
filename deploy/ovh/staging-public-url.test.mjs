import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const compose = await readFile(new URL('./compose.staging.yaml', import.meta.url), 'utf8')

test('staging separates the internal listener from the public browser origin', () => {
  assert.match(compose, /HOSTNAME: 0\.0\.0\.0/)
  const publicOrigin = '${MIDAS_STAGING_SITE_URL:-http://127.0.0.1:4623}'
  for (const name of ['AUTH_URL', 'NEXTAUTH_URL', 'SITE_URL', 'NEXT_PUBLIC_SITE_URL']) {
    assert.ok(compose.includes(`${name}: ${publicOrigin}`), name)
  }
})
