import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DOMParser } from '@xmldom/xmldom'
import { jsonfeedToRSS, jsonfeedToAtom } from './index.js'
import { jsonfeedToAtomObject } from './jsonfeed-to-atom-object.js'
import { generateTitle } from './lib/generate-atom-title.js'
import packageInfo from './package.json' with { type: 'json' }
import snapshot from './snapshots/atom-object.json' with { type: 'json' }
import testFeed from './snapshots/atom-feed.json' with { type: 'json' }

/** @import { Attachment, AtomJSONFeed, Author, Item, JsonFeedToAtomOptions } from './types.js' */

/** @type {AtomJSONFeed} */
const baseFeed = {
  title: 'a feed',
  version: 'https://jsonfeed.org/version/1.1',
  feed_url: 'https://example.com/feed.json',
  items: []
}
const id = 'urn:example:post'
const date = '2018-04-07T22:06:43.000Z'

/** @param {string} xml */
function parseFeed (xml) {
  const { documentElement } = new DOMParser().parseFromString(xml, 'application/xml')
  assert.ok(documentElement)
  return documentElement
}

test('validates required input and requires JSON Feed 1.1', () => {
  assert.throws(() => jsonfeedToAtom({ ...baseFeed, title: '' }), /missing title/)
  assert.throws(() => jsonfeedToAtom({ ...baseFeed, feed_url: '' }), /missing feed_url/)
  // @ts-expect-error JSON Feed 1 is not accepted by the typed API either.
  assert.throws(() => jsonfeedToAtom({ ...baseFeed, version: 'https://jsonfeed.org/version/1' }), /version 1\.1 required/)
})

test('generates a plain-text title from the first available field', () => {
  const item = { id, title: 'Explicit', summary: ' Summary \n next line', content_text: ' Text ', content_html: '<h1>Fish &amp; <a href="https://example.com">chips</a></h1>' }
  assert.equal(generateTitle(item), 'Explicit')
  assert.equal(generateTitle({ ...item, title: '' }), 'Summary')
  assert.equal(generateTitle({ ...item, title: '', summary: '' }), 'Text')
  assert.equal(generateTitle({ id, content_html: item.content_html }), 'Fish & chips')
  assert.equal(generateTitle({ id, content_html: '<hr><p>After the rule</p>' }), '-'.repeat(40))
  assert.equal(generateTitle({ id, content_text: 'First sentence. Second sentence.' }), 'First sentence. Second sentence.')
  assert.equal(generateTitle({ id, content_text: '🍟'.repeat(101) }), '🍟'.repeat(100) + '…')
  assert.throws(() => generateTitle({ id }), /can't generate a title for entry urn:example:post/)
})

test('matches the Atom object and XML snapshots', () => {
  const feed = /** @type {AtomJSONFeed} */ (testFeed)
  const rights = `© ${new Date().getFullYear()} Bret Comnes`
  const expected = structuredClone(snapshot)
  expected.feed.rights = rights
  expected.feed.generator['@version'] = packageInfo.version
  assert.deepEqual(jsonfeedToAtomObject(feed), expected)

  const xml = readFileSync(new URL('./snapshots/atom.xml', import.meta.url), 'utf8')
    .replace(`version="${snapshot.feed.generator['@version']}">${packageInfo.name}</generator>`,
      `version="${packageInfo.version}">${packageInfo.name}</generator>`)
    .replace(`<rights>${snapshot.feed.rights}</rights>`, `<rights>${rights}</rights>`)
  assert.equal(jsonfeedToAtom(feed), xml)
})

test('escapes HTML as XML text and emits at most one Atom content element', () => {
  const html = '<p title="A &amp; B">&lt;strong&gt; &#x1f35f; &nbsp; ]]> 🍟</p>'
  const plain = '<text> & literal &amp; text'
  const xml = jsonfeedToAtom({
    ...baseFeed,
    items: [
      { id, title: 'HTML', content_html: html, content_text: 'plain alternative', date_modified: date },
      { id: `${id}-text`, title: 'Text', content_text: plain, date_published: date },
      { id: `${id}-link`, title: 'Link', url: 'https://example.com/post', date_published: date }
    ]
  })
  assert.doesNotMatch(xml, /<!\[CDATA\[|plain alternative/)
  assert.match(xml, /<content type="html">&lt;p/)
  const feed = parseFeed(xml)
  assert.equal(feed.namespaceURI, 'http://www.w3.org/2005/Atom')
  const entries = [...feed.getElementsByTagName('entry')]
  assert.deepEqual(entries.map(entry => [...entry.getElementsByTagName('content')].map(content => [
    content.getAttribute('type'), content.textContent, content.children.length
  ])), [[['html', html, 0]], [['text', plain, 0]], []])
})

test('prefers 1.1 authors, falls back to legacy authors, and emits xml:lang', () => {
  const authors = [{ name: 'Alice', url: 'https://example.com/alice' }, { name: 'Bob' }]
  const legacy = { name: 'Legacy' }
  const data = { content_text: 'hello', date_published: date }
  const root = parseFeed(jsonfeedToAtom({
    ...baseFeed,
    authors,
    author: legacy,
    language: 'en',
    items: [
      { ...data, id, language: 'fr', author: legacy, authors: [{ name: 'Carol' }, { name: 'Dan' }] },
      { ...data, id: `${id}-legacy`, author: legacy },
      { ...data, id: `${id}-inherited` },
      { ...data, id: `${id}-empty`, author: legacy, authors: [] },
      { ...data, id: `${id}-unnamed`, authors: [{ url: 'https://example.com/author' }] }
    ]
  }))
  const xmlNamespace = 'http://www.w3.org/XML/1998/namespace'
  assert.equal(root.getAttributeNS(xmlNamespace, 'lang'), 'en')
  assert.deepEqual([...root.children].filter(element => element.localName === 'author').map(author =>
    author.getElementsByTagName('name')[0]?.textContent), ['Alice', 'Bob'])
  const entries = [...root.getElementsByTagName('entry')]
  assert.equal(entries[0]?.getAttributeNS(xmlNamespace, 'lang'), 'fr')
  assert.deepEqual(entries.map(entry => [...entry.getElementsByTagName('name')].map(name => name.textContent)), [
    ['Carol', 'Dan'], ['Legacy'], ['Alice', 'Bob'], ['Alice', 'Bob'], ['https://example.com/author']
  ])
  assert.match(jsonfeedToAtom({ ...baseFeed, author: legacy }), /<name>Legacy<\/name>/)
})

test('preserves enclosure sizes, pagination, custom self URL and chronological dates', () => {
  /** @type {Author} */
  const author = { name: 'Author' }
  /** @type {Attachment} */
  const emptyFile = { url: 'https://example.com/empty', mime_type: 'application/octet-stream', size_in_bytes: 0 }
  const newest = '2018-04-07T21:30:00-02:00'
  /** @type {Item} */
  const item = { id, content_text: 'hello', date_published: date, date_modified: newest, attachments: [emptyFile] }
  /** @type {AtomJSONFeed} */
  const feed = { ...baseFeed, author, next_url: 'https://json.example.com/next.json?x=1&y=2', items: [item, { id: `${id}-2`, content_text: 'later local time', date_published: '2018-04-07T23:00:00Z' }] }
  /** @type {JsonFeedToAtomOptions} */
  const options = {
    feedURLFn (url, jsonFeed) {
      assert.equal(url, feed.feed_url)
      assert.equal(jsonFeed, feed)
      return 'https://example.com/custom.atom'
    }
  }
  const xml = jsonfeedToRSS(feed, { format: 'atom', ...options })
  assert.equal(xml, jsonfeedToAtom(feed, options))
  const root = parseFeed(xml)
  assert.equal(root.getElementsByTagName('updated')[0]?.textContent, newest)
  assert.equal(root.getElementsByTagName('id')[0]?.textContent, 'https://example.com/custom.atom')
  const links = [...root.getElementsByTagName('link')]
  assert.equal(links.find(link => link.getAttribute('rel') === 'self')?.getAttribute('href'), 'https://example.com/custom.atom')
  assert.equal(links.find(link => link.getAttribute('rel') === 'enclosure')?.getAttribute('length'), '0')
  assert.equal(links.find(link => link.getAttribute('rel') === 'next')?.getAttribute('href'), 'https://json.example.com/next.xml?x=1&y=2')
})

test('omits unset optional fields from the object but preserves empty content and categories', () => {
  const { feed } = jsonfeedToAtomObject({
    ...baseFeed,
    language: '',
    items: [{ id, title: 'Empty content', content_text: '', tags: [] }]
  })
  const entry = feed.entry?.[0]
  assert.ok(entry)
  assert.deepEqual(Object.keys(feed), ['@xmlns', 'title', 'id', 'updated', 'link', 'author', 'generator', 'entry'])
  assert.deepEqual(Object.keys(entry), ['id', 'title', 'updated', 'author', 'content', 'link', 'category'])
  assert.deepEqual(entry.content, { '@type': 'text', '#text': '' })
  assert.deepEqual(entry.category, [])
})

test('uses the current timestamp for undated entries and feeds with no dates', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(date) })
  const feed = { ...baseFeed, items: [{ id, content_text: 'Undated' }] }
  const object = jsonfeedToAtomObject(feed).feed
  assert.equal(object.updated, date)
  assert.equal(object.entry?.[0]?.updated, date)
  assert.equal(jsonfeedToAtomObject(baseFeed).feed.updated, date)
})
