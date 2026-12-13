import assert from 'node:assert/strict'
import test from 'node:test'
import { applePodcastCategories } from './lib/apple-podcast-categories.js'
import { parseApplePodcastCategories } from './scripts/generate-apple-podcast-categories.js'

const categoryTable = `
  <table><tr><td>Unrelated table</td></tr></table>
  <table><tbody>
    <tr><th><strong>Supported categories</strong></th><th>Corresponding programming</th></tr>
    <tr>
      <td><p><a href="/arts">Arts</a></p><ul><li>Fashion &amp; Beauty</li></ul></td>
      <td><p>Arts</p><ul><li>Fashion &amp;amp;  Beauty</li></ul></td>
    </tr>
    <tr>
      <td><p>Sports</p><ul><li>American Football</li><li>Football (Soccer)</li></ul></td>
      <td><p>Sports</p><ul><li>Football</li><li>Soccer</li></ul></td>
    </tr>
    <tr><td><p>True Crime</p></td><td><p>True Crime</p></td></tr>
  </tbody></table>
`

test('extracts exact Apple RSS names rather than storefront labels', () => {
  const extracted = parseApplePodcastCategories(categoryTable)
  assert.deepEqual(extracted, { Arts: ['Fashion & Beauty'], Sports: ['Football', 'Soccer'], 'True Crime': [] })
  for (const [category, subcategories] of Object.entries(extracted)) {
    assert.ok(subcategories.every(value => applePodcastCategories[category]?.includes(value)))
  }
  assert.deepEqual(applePodcastCategories['True Crime'], [])
})

test('fails closed when the category table is missing, ambiguous, or malformed', () => {
  assert.throws(() => parseApplePodcastCategories('<p>Maintenance</p>'), /Expected one Apple Podcasts category table/)
  assert.throws(() => parseApplePodcastCategories(categoryTable.repeat(2)), /Expected one Apple Podcasts category table/)
  assert.throws(() => parseApplePodcastCategories(categoryTable.replace('<li>Soccer</li>', '')), /Unexpected Apple Podcasts category row: Sports/)
  assert.throws(() => parseApplePodcastCategories(categoryTable.replace('<li>Soccer</li>', '<li>Football</li>')), /Unexpected Apple Podcasts category row: Sports/)
})
