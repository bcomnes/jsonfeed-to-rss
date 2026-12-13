import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const title = 'Podcast specification audit findings'
const marker = '<!-- jsonfeed-to-rss:podcast-spec-audit -->'
const checks = [
  ['Apple Podcasts categories', 'scripts/generate-apple-podcast-categories.js', '--check'],
  ['Upstream podcast specifications', 'scripts/check-podcast-spec.js']
]

/**
 * Reconcile bot-owned audit issues with the latest run. Keep the oldest issue
 * open while findings persist so prior discussion and notifications stay in one place.
 * @param {{number: number, body?: string, user?: {login?: string}}[]} issues
 * @param {{name: string, passed: boolean, output: string}[]} results
 * @param {string} runURL
 * @returns {{method: string, path: string, payload: Record<string, string>}[]}
 */
export function planIssueUpdates (issues, results, runURL) {
  const tracked = issues.filter(issue => issue.user?.login === 'github-actions[bot]' && issue.body?.includes(marker))
    .sort((a, b) => a.number - b.number)
  if (results.every(result => result.passed)) {
    return tracked.flatMap(issue => closeIssue(issue.number, `The [latest audit](${runURL}) passed both checks.`))
  }

  const body = [
    marker,
    `Latest run: [Podcast specification audit](${runURL})`,
    ...results.map(({ name, passed, output }) => [
      `### ${name}: ${passed ? 'passed' : 'failed'}`,
      output.trim().slice(0, 6000).split('\n').map(line => `    ${line}`).join('\n')
    ].join('\n\n'))
  ].join('\n\n')
  const [current, ...duplicates] = tracked
  if (!current) return [{ method: 'POST', path: 'issues', payload: { title, body } }]

  return [
    { method: 'PATCH', path: `issues/${current.number}`, payload: { title, body } },
    ...duplicates.flatMap(issue => closeIssue(issue.number, `Superseded by #${current.number}, which tracks the [latest audit](${runURL}).`, 'not_planned'))
  ]
}

/** @param {number} number @param {string} body @param {string} [reason] */
function closeIssue (number, body, reason = 'completed') {
  return [
    { method: 'POST', path: `issues/${number}/comments`, payload: { body } },
    { method: 'PATCH', path: `issues/${number}`, payload: { state: 'closed', state_reason: reason } }
  ]
}

/** @param {string[]} args @param {string} [input] */
function github (args, input) {
  const result = spawnSync('gh', ['api', ...args], { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`GitHub API request failed: ${result.stderr.trim()}`)
  return result.stdout
}

function main () {
  const { GITHUB_REPOSITORY: repo, GITHUB_SERVER_URL: server, GITHUB_RUN_ID: run } = process.env
  if (!repo || !server || !run) throw new Error('Run this reporter in GitHub Actions')

  const results = checks.map(([name, ...args]) => {
    if (!name) throw new Error('Audit check is missing a name')
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 5 * 60 * 1000 })
    const output = [result.stdout, result.stderr, result.error?.message, result.signal].filter(Boolean).join('\n')
    for (const line of output.trim().split('\n')) console.log(`  ${line}`)
    return { name, output, passed: result.status === 0 }
  })

  const endpoint = `repos/${repo}/issues`
  const pages = JSON.parse(github(['--paginate', '--slurp', `${endpoint}?state=open&per_page=100`]))
  const issues = pages.flat().filter(/** @param {{pull_request?: unknown}} issue */ issue => !issue.pull_request)
  for (const { method, path, payload } of planIssueUpdates(issues, results, `${server}/${repo}/actions/runs/${run}`)) {
    github(['--method', method, `repos/${repo}/${path}`, '--input', '-'], JSON.stringify(payload))
    console.log(`${method} ${path}`)
  }
  if (results.some(result => !result.passed)) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
