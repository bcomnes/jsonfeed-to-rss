import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { jsonfeedToRSS } from './index.js'
import { jsonfeedToRSSObject } from './jsonfeed-to-rss-object.js'

function makeFeed () {
  return {
    version: /** @type {const} */ ('https://jsonfeed.org/version/1.1'),
    title: 'A show',
    description: 'Podcast description',
    feed_url: 'https://example.com/feed.json',
    home_page_url: 'https://example.com/',
    _itunes: { image: 'https://example.com/art.jpg', explicit: false },
    items: [{
      id: 'episode-1',
      title: 'Episode One',
      attachments: [{ url: 'https://example.com/episode.mp3', mime_type: 'audio/mpeg', size_in_bytes: 0 }]
    }]
  }
}

test('validates resolved categories without changing fallback precedence or escaping', () => {
  const feed = makeFeed()
  const options = { category: ['Arts', 'Fashion & Beauty'] }
  const fromOptions = jsonfeedToRSS(feed, options)
  assert.match(fromOptions, /<itunes:category text="Fashion &amp; Beauty"/)
  assert.doesNotMatch(fromOptions, /&amp;amp;/)

  /** @type {Parameters<typeof jsonfeedToRSSObject>[0]} */
  const legacy = { ...feed, _itunes: { ...feed._itunes, categories: [], category: 'Sports', subcategory: 'Soccer' } }
  assert.match(jsonfeedToRSS(legacy, options), /<itunes:category text="Soccer"/)
  /** @type {Parameters<typeof jsonfeedToRSSObject>[0]} */
  const current = { ...legacy, _itunes: { ...legacy._itunes, categories: [{ category: 'True Crime' }] } }
  assert.match(jsonfeedToRSS(current, options), /<itunes:category text="True Crime"/)
  assert.throws(() => jsonfeedToRSSObject(feed), /missing Apple Podcasts category/)
  assert.throws(() => jsonfeedToRSSObject(feed, { category: ['Arts', 'Soccer'] }), /unsupported Apple Podcasts subcategory Arts > Soccer; see https:\/\/podcasters\.apple\.com\/support\/1691/)
  /** @type {any} */
  const categories = [{ category: 'Technology' }, { category: 'Sports' }, { category: 'Arts' }]
  assert.throws(() => jsonfeedToRSSObject({ ...feed, _itunes: { ...feed._itunes, categories } }), /at most two categories/)
})

test('rejects invalid required show metadata and episode enclosure sizes', () => {
  const feed = makeFeed()
  const options = { category: ['Technology'] }
  assert.doesNotThrow(() => jsonfeedToRSSObject(feed, options))
  assert.throws(() => jsonfeedToRSSObject({ ...feed, items: [] }, options), /requires at least one item with an attachment/)
  assert.throws(() => jsonfeedToRSSObject({ ...feed, description: '' }, options), /missing podcast description/)
  assert.throws(() => jsonfeedToRSSObject({ ...feed, _itunes: { ...feed._itunes, explicit: /** @type {any} */ ('false') } }, options), /_itunes\.explicit must be a boolean/)
  const attachment = feed.items[0]?.attachments[0]
  assert.ok(attachment)
  for (const size of [-1, 0.5, Number.NaN]) {
    attachment.size_in_bytes = size
    assert.throws(() => jsonfeedToRSSObject(feed, options), /item episode-1 enclosure size_in_bytes must be a non-negative integer/)
  }
})

test('validates episode and season numbers and permits episodic items without one', () => {
  const feed = makeFeed()
  const item = feed.items[0]
  assert.ok(item)
  const options = { category: ['Technology'] }
  const serialFeed = { ...feed, _itunes: { ...feed._itunes, type: /** @type {const} */ ('serial') } }
  assert.throws(() => jsonfeedToRSSObject(serialFeed, options), /serial podcast item episode-1 requires _itunes\.episode/)
  assert.throws(() => jsonfeedToRSSObject({ ...serialFeed, items: [{ ...item, _itunes: { episode: 0 } }] }, options), /item episode-1 episode must be a positive integer/)
  assert.throws(() => jsonfeedToRSSObject({ ...feed, items: [{ ...item, _itunes: { season: 1.5 } }] }, options), /item episode-1 season must be a positive integer/)
  assert.match(jsonfeedToRSS({ ...serialFeed, items: [{ ...item, _itunes: { episode: 1, season: 2 } }] }, options), /<itunes:episode>1<\/itunes:episode>/)
})

test('standalone Apple Podcasts validators match their source schema', () => {
  execFileSync(process.execPath, ['scripts/generate-apple-podcast-validation.js', '--check'], {
    cwd: new URL('.', import.meta.url),
    stdio: 'inherit'
  })
})
