import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const compose = await readFile(new URL('./supabase.staging.yaml', import.meta.url), 'utf8')

test('Google OAuth credentials stay outside Git in a staging-only secret file', () => {
  assert.match(compose, /google-oauth\.secret/)
  assert.match(compose, /required: false/)
  assert.doesNotMatch(compose, /GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID\s*:/)
  assert.doesNotMatch(compose, /GOTRUE_EXTERNAL_GOOGLE_SECRET\s*:/)
})

test('tunnel URLs keep Supabase callback and MIDAS return origins distinct', () => {
  assert.match(compose, /MIDAS_SUPABASE_EXTERNAL_URL:-http:\/\/127\.0\.0\.1:4621/)
  assert.match(
    compose,
    /MIDAS_GOOGLE_OAUTH_REDIRECT_URI:-http:\/\/127\.0\.0\.1:4621\/auth\/v1\/callback/,
  )
  assert.match(compose, /MIDAS_STAGING_SITE_URL:-http:\/\/127\.0\.0\.1:4623/)
  assert.match(compose, /MIDAS_STAGING_AUTH_REDIRECT_ALLOW_LIST:-http:\/\/127\.0\.0\.1:4623\/\*\*/)
})
