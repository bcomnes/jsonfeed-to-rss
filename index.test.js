import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { create } from 'xmlbuilder2'
import { jsonfeedToAtom, jsonfeedToRSS } from './index.js'
import { jsonfeedToAtomObject } from './jsonfeed-to-atom-object.js'
import { jsonfeedToRSSObject } from './jsonfeed-to-rss-object.js'
import { cleanDeep } from './lib/clean-deep.js'
import { generateTitle } from './lib/generate-title.js'
import { htmlToPlainText } from './lib/html-to-plain-text.js'
import packageInfo from './package.json' with { type: 'json' }

const extendedFeed = readJSON('./snapshots/extended-feed.json')
const readmeFeed = readJSON('./snapshots/readme-feed.json')
const podcastFeed = readJSON('./snapshots/podcast-feed.json')
const podcastOptions = readJSON('./snapshots/podcast-opts.json')
const datedOptions = { copyright: '© 2018 Bret Comnes' }
const undatedAuthorOptions = { copyright: '© 2018 ' }

test('exposes only named converter exports', async () => {
  const [root, rss, atom] = await Promise.all([
    import('./index.js'),
    import('./jsonfeed-to-rss-object.js'),
    import('./jsonfeed-to-atom-object.js')
  ])
  assert.deepEqual(Object.keys(root), ['jsonfeedToAtom', 'jsonfeedToRSS'])
  assert.deepEqual(Object.keys(rss), ['jsonfeedToRSSObject'])
  assert.deepEqual(Object.keys(atom), ['jsonfeedToAtomObject'])
})

test('explains how to pass raw JSON text to either converter', () => {
  const text = JSON.stringify(readmeFeed)
  const expected = { name: 'TypeError', message: /expected a parsed JSON Feed object; use JSON\.parse\(\)/ }

  // @ts-expect-error Exercise the runtime error for a string input.
  assert.throws(() => jsonfeedToRSS(text), expected)
  // @ts-expect-error Exercise the Atom format selected through the RSS entry point.
  assert.throws(() => jsonfeedToRSS(text, { format: 'atom' }), expected)
  // @ts-expect-error The named Atom converter also requires a parsed object.
  assert.throws(() => jsonfeedToAtom(text), expected)
  // @ts-expect-error The RSS object builder is a public entry point too.
  assert.throws(() => jsonfeedToRSSObject(text), expected)
  // @ts-expect-error The Atom object builder is a public entry point too.
  assert.throws(() => jsonfeedToAtomObject(text), expected)
  assert.doesNotThrow(() => jsonfeedToRSS(JSON.parse(text)))
})

test('requires exactly JSON Feed version 1.1', () => {
  /** @type {any} */
  const validFeed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'A feed title',
    home_page_url: 'https://example.com',
    feed_url: 'https://example.com/feed.json',
    items: []
  }

  assert.doesNotThrow(() => jsonfeedToRSS(validFeed))

  for (const version of [
    undefined,
    'https://jsonfeed.org/version/1',
    'https://example.com/json-feed-version'
  ]) {
    assert.throws(
      () => jsonfeedToRSS({ ...validFeed, version }),
      /JSON Feed version 1\.1 required/
    )
  }
})

test('RSS is the default format and preserves literal HTML as XML text', () => {
  const html = '<p>before]]>after &amp; &nbsp; &#x1f35f; &#1; & more</p>'
  const feed = {
    version: /** @type {const} */ ('https://jsonfeed.org/version/1.1'),
    title: 'Example',
    feed_url: 'https://example.com/feed.json',
    home_page_url: 'https://example.com',
    items: [{ id: 'item-1', content_html: html, date_published: '2026-01-01T00:00:00Z' }]
  }
  const xml = jsonfeedToRSS(feed, { format: 'rss' })
  assert.equal(xml, jsonfeedToRSS(feed))
  assert.doesNotMatch(xml, /<!\[CDATA\[/)
  const doc = create(xml).root().node.ownerDocument
  assert.ok(doc)
  assert.equal(doc.getElementsByTagName('content:encoded')[0]?.textContent, html)
  // @ts-expect-error Unknown formats are rejected at the runtime boundary, too.
  assert.throws(() => jsonfeedToRSS(feed, { format: 'json' }), /format must be rss or atom/)
})

test('reports missing properties', () => {
  /** @type {any} */
  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'A feed title',
    home_page_url: 'https://example.com',
    feed_url: 'https://example.com/feed.json',
    items: []
  }

  assert.throws(
    () => jsonfeedToRSS({ ...feed, title: '' }),
    /missing title/
  )
  assert.throws(
    () => jsonfeedToRSS({ ...feed, feed_url: '' }),
    /missing feed_url/
  )
  assert.throws(
    () => jsonfeedToRSS({ ...feed, home_page_url: '' }),
    /missing home_page_url/
  )
})

test('prefers JSON Feed 1.1 authors and language', () => {
  const rss = jsonfeedToRSSObject({
    version: 'https://jsonfeed.org/version/1.1',
    title: 'A feed title',
    home_page_url: 'https://example.com',
    feed_url: 'https://example.com/feed.json',
    language: 'fr-CA',
    author: { name: 'Deprecated author' },
    authors: [{ name: 'Preferred author' }],
    items: [{
      id: 'item-1',
      content_text: 'An item',
      author: { name: 'Deprecated item author' },
      authors: [{ name: 'Preferred item author' }]
    }]
  })

  assert.equal(rss['rss'].channel.language, 'fr-CA')
  assert.equal(rss['rss'].channel['dc:creator'], undefined)
  assert.equal(rss['rss'].channel.item[0]['dc:creator'], 'Preferred item author')
  assert.match(rss['rss'].channel.copyright, /Preferred author$/)
})

test('generateTitle', () => {
  const simpleTitle = 'Hey this is a title'
  assert.equal(generateTitle({ title: simpleTitle }), simpleTitle)

  const missingTitle = {
    summary: 'This is a summary',
    content_text: 'This is some text',
    content_html: '<p>yo</p>  '
  }
  assert.equal(generateTitle(missingTitle), missingTitle.summary)

  const { summary: _summary, ...missingSummary } = missingTitle
  assert.equal(generateTitle(missingSummary), missingSummary.content_text)

  const { content_text: _contentText, ...missingText } = missingSummary
  assert.equal(generateTitle(missingText), 'yo')

  assert.equal(generateTitle({ content_text: 'First sentence. Second sentence.' }), 'First sentence')
  assert.throws(() => generateTitle({}), /can't generate a title/)
})

test('converts HTML to readable plain text', () => {
  assert.equal(
    htmlToPlainText('<p>&#8220;Hi&#8221; <a href="https://example.com">there</a><img src="image.jpg"></p>'),
    '“Hi” there'
  )
})

test('removes empty nested values without removing meaningful falsy values', () => {
  assert.deepEqual(
    cleanDeep({
      emptyString: '',
      emptyArray: [null, '', {}],
      nested: { empty: undefined, value: 'kept' },
      falseValue: false,
      zero: 0,
      notANumber: Number.NaN
    }),
    {
      nested: { value: 'kept' },
      falseValue: false,
      zero: 0,
      notANumber: Number.NaN
    }
  )
})

test('prunes arrays and null-prototype objects without changing other object types', () => {
  const date = new Date(0)
  const object = Object.assign(Object.create(null), { empty: '', value: false })
  const input = [null, [undefined], object, date, 0]
  assert.deepEqual(cleanDeep(input), [{ value: false }, date, 0])
  assert.equal(input.length, 5)
  assert.equal(object.empty, '')
})

test('merges partial iTunes owner options', () => {
  const rss = jsonfeedToRSSObject({
    version: 'https://jsonfeed.org/version/1.1',
    title: 'A podcast',
    home_page_url: 'https://example.com',
    feed_url: 'https://example.com/feed.json',
    description: 'A podcast description',
    items: [{
      id: 'episode-1',
      title: 'Episode one',
      attachments: [{
        url: 'https://example.com/episode.mp3',
        mime_type: 'audio/mpeg',
        size_in_bytes: 123
      }]
    }],
    _itunes: {
      owner: { name: 'Owner name' },
      image: 'https://example.com/show-3000.jpg',
      categories: [{ category: 'Technology' }],
      explicit: false
    }
  }, {
    itunes: { owner: { email: 'owner@example.com' } },
    legacyITunesTags: true
  })

  assert.deepEqual(rss['rss'].channel['itunes:owner'], {
    'itunes:name': 'Owner name',
    'itunes:email': 'owner@example.com'
  })
})

test('emits the current Apple Podcasts tag profile', () => {
  const rss = jsonfeedToRSSObject({
    version: 'https://jsonfeed.org/version/1.1',
    title: 'A podcast',
    home_page_url: 'https://example.com',
    feed_url: 'https://example.com/feed.json',
    description: 'A podcast description',
    items: [{
      id: 'episode-1',
      title: 'Episode one',
      attachments: [{
        url: 'https://example.com/episode.mp3',
        mime_type: 'audio/mpeg',
        size_in_bytes: 123,
        duration_in_seconds: 90
      }],
      _itunes: {
        episode: 1,
        season: 1,
        explicit: true
      }
    }],
    _itunes: {
      title: 'Apple title',
      image: 'https://example.com/show-3000.jpg',
      categories: [
        { category: 'Science', subcategory: 'Astronomy' },
        { category: 'Technology' }
      ],
      explicit: false,
      owner: { email: 'legacy@example.com' },
      summary: 'Legacy summary',
      subtitle: 'Legacy subtitle'
    }
  })

  assert.equal(rss['rss'].channel['itunes:title'], 'Apple title')
  assert.equal(rss['rss'].channel['itunes:explicit'], 'false')
  assert.equal(rss['rss'].channel['itunes:owner'], undefined)
  assert.equal(rss['rss'].channel['itunes:summary'], undefined)
  assert.deepEqual(rss['rss'].channel['itunes:category'], [
    {
      '@text': 'Science',
      'itunes:category': { '@text': 'Astronomy' }
    },
    { '@text': 'Technology' }
  ])
  assert.equal(rss['rss'].channel.item[0]['itunes:explicit'], 'true')
  assert.equal(rss['rss'].channel.item[0]['itunes:duration'], '1:30')
  assert.equal(rss['rss'].channel.item[0]['itunes:isClosedCaptioned'], undefined)
})

test('validates required Apple Podcasts metadata with cited errors', () => {
  /** @type {any} */
  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'A podcast',
    home_page_url: 'https://example.com',
    feed_url: 'https://example.com/feed.json',
    description: 'A podcast description',
    items: [{
      id: 'episode-1',
      attachments: [{
        url: 'https://example.com/episode.mp3',
        mime_type: 'audio/mpeg',
        size_in_bytes: 123
      }]
    }],
    _itunes: {
      image: 'https://example.com/show-3000.jpg',
      categories: [{ category: 'Technology' }]
    }
  }

  assert.throws(
    () => jsonfeedToRSSObject(feed),
    /missing _itunes\.explicit boolean; see https:\/\/podcasters\.apple\.com\/support\/823-podcast-requirements/
  )
})

test('enforces current Apple categories, serial numbering, and enclosures', () => {
  const invalidCategory = makeAppleFeed()
  invalidCategory['_itunes'].categories = [{ category: 'Games & Hobbies' }]
  assert.throws(
    () => jsonfeedToRSSObject(invalidCategory),
    /unsupported Apple Podcasts category Games & Hobbies; see https:\/\/podcasters\.apple\.com\/support\/1691-apple-podcasts-categories/
  )

  const incompleteEnclosure = makeAppleFeed()
  delete incompleteEnclosure.items[0].attachments[0].size_in_bytes
  assert.throws(
    () => jsonfeedToRSSObject(incompleteEnclosure),
    /enclosure requires url, mime_type, and size_in_bytes/
  )

  const serial = makeAppleFeed()
  serial['_itunes'].type = 'serial'
  assert.throws(
    () => jsonfeedToRSSObject(serial),
    /serial podcast item episode-1 requires _itunes\.episode/
  )
})

test('preserves Apple feed moves and truncates descriptions by UTF-8 bytes', () => {
  const feed = makeAppleFeed()
  feed.description = `${'a'.repeat(3998)}😀`
  feed['_itunes'].new_feed_url = 'https://media.example.com/new-feed.xml'

  const rss = jsonfeedToRSSObject(feed, {
    feedURLFn: url => url.replace('media.example.com', 'wrong.example.com')
  })

  assert.equal(
    rss['rss'].channel['itunes:new-feed-url'],
    'https://media.example.com/new-feed.xml'
  )
  assert.equal(Buffer.byteLength(rss['rss'].channel.description), 4000)
  assert.match(rss['rss'].channel.description, /…$/)
  assert.doesNotMatch(rss['rss'].channel.description, /�/)
})

test('object snapshot', () => {
  const rssObject = jsonfeedToRSSObject(extendedFeed, datedOptions)
  const expected = readJSON('./snapshots/extended-feed-rss.json')
  expected.rss.channel.generator = expected.rss.channel.generator.replace(/^jsonfeed-to-rss \S+ /, `jsonfeed-to-rss ${packageInfo.version} `)
  assert.deepEqual(rssObject, expected)
})

test('XML snapshots', async t => {
  const fixtures = [
    [extendedFeed, datedOptions, './snapshots/extended-feed-rss.xml'],
    [readmeFeed, datedOptions, './snapshots/readme-feed-rss.xml'],
    [podcastFeed, { ...podcastOptions, ...undatedAuthorOptions }, './snapshots/podcast-feed-rss.xml'],
    [podcastFeed, undatedAuthorOptions, './snapshots/podcast-no-itunes-feed-rss.xml']
  ]

  for (const [feed, options, snapshot] of fixtures) {
    await t.test(snapshot, () => {
      const expected = readFileSync(new URL(snapshot, import.meta.url), 'utf8')
        .replace(/<generator>jsonfeed-to-rss \S+ /, `<generator>jsonfeed-to-rss ${packageInfo.version} `)
      assert.equal(jsonfeedToRSS(feed, options), expected)
    })
  }
})

/**
 * @param {string} path
 * @returns {any}
 */
function readJSON (path) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
}

/**
 * @returns {any}
 */
function makeAppleFeed () {
  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'A podcast',
    home_page_url: 'https://example.com',
    feed_url: 'https://example.com/feed.json',
    description: 'A podcast description',
    _itunes: {
      image: 'https://example.com/show-3000.jpg',
      categories: [{ category: 'Technology' }],
      explicit: false
    },
    items: [{
      id: 'episode-1',
      title: 'Episode one',
      attachments: [{
        url: 'https://example.com/episode.mp3',
        mime_type: 'audio/mpeg',
        size_in_bytes: 123
      }]
    }]
  }
}
