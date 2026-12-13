import assert from 'node:assert/strict'
import test from 'node:test'
import { planIssueUpdates } from './scripts/report-podcast-audit.js'

const runURL = 'https://github.com/example/project/actions/runs/123'
const marker = '<!-- jsonfeed-to-rss:podcast-spec-audit -->'
const bot = { login: 'github-actions[bot]' }
const checks = [
  { name: 'Apple Podcasts categories', passed: true, output: 'Apple categories match.' },
  { name: 'Upstream podcast specifications', passed: false, output: 'Review the upstream diff.\n## Not a heading' }
]

/** @param {number} number */
const issue = number => ({ number, body: marker, user: bot })

test('creates an audit issue with both results and the run URL', () => {
  const [create, ...rest] = planIssueUpdates([], checks, runURL)
  assert.ok(create)
  assert.deepEqual(rest, [])
  assert.equal(create.method, 'POST')
  assert.equal(create.path, 'issues')
  const body = create.payload['body'] ?? ''
  assert.ok(body.includes(runURL))
  assert.match(body, /Apple Podcasts categories: passed/)
  assert.match(body, /Upstream podcast specifications: failed/)
  assert.match(body, /^ {4}## Not a heading$/m)
})

test('updates the original audit issue and supersedes only bot-owned duplicates', () => {
  const unrelated = [{ number: 1, body: marker, user: { login: 'maintainer' } }, { number: 2, body: 'Unrelated bot issue', user: bot }]
  const updates = planIssueUpdates([issue(12), ...unrelated, issue(10)], checks, runURL)
  assert.deepEqual(updates.map(({ method, path }) => [method, path]), [
    ['PATCH', 'issues/10'], ['POST', 'issues/12/comments'], ['PATCH', 'issues/12']
  ])
  assert.match(updates[1]?.payload['body'] ?? '', /Superseded by #10/)
  assert.equal(updates[2]?.payload['state_reason'], 'not_planned')
})

test('a clean audit closes tracked issues without creating a new issue', () => {
  const clean = checks.map(check => ({ ...check, passed: true }))
  assert.deepEqual(planIssueUpdates([], clean, runURL), [])
  assert.deepEqual(planIssueUpdates([issue(10)], clean, runURL), [
    { method: 'POST', path: 'issues/10/comments', payload: { body: `The [latest audit](${runURL}) passed both checks.` } },
    { method: 'PATCH', path: 'issues/10', payload: { state: 'closed', state_reason: 'completed' } }
  ])
})
