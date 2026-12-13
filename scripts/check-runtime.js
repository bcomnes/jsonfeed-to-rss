import assert from 'node:assert/strict'
import { jsonfeedToRSS as convert } from '../index.js'

const feed = {
  version: /** @type {const} */ ('https://jsonfeed.org/version/1.1'),
  title: 'Example feed',
  feed_url: 'https://example.com/feed.json',
  home_page_url: 'https://example.com/',
  items: [{ id: 'test', content_html: '<p>Before]]>after</p>' }]
}

assert.match(convert(feed), /<rss\b/)
assert.match(convert(feed, { format: 'atom' }), /<feed\b/)
