import packageInfo from './package.json' with { type: 'json' }
import { generateTitle } from './lib/generate-atom-title.js'

/** @import { Author, Item, JSONFeed } from './lib/json-feed-types.d.ts' */

/**
 * Atom requires the source feed URL for its ID and self link, even though JSON Feed makes it optional.
 * @typedef {JSONFeed & { feed_url: string }} AtomJSONFeed
 */

/**
 * @typedef {object} JsonFeedToAtomOptions
 * @property {(feedURL: string, jsonFeed: AtomJSONFeed) => string} [feedURLFn]
 */

/**
 * @typedef {{ '@rel': string, '@href': string, '@type'?: string, '@length'?: number }} AtomLink
 */

const JSON_FEED_VERSION = 'https://jsonfeed.org/version/1.1'

/**
 * Convert a JSON Feed 1.1 document into an Atom serialization object.
 *
 * @param {AtomJSONFeed} jf
 * @param {JsonFeedToAtomOptions} [opts]
 */
export function jsonfeedToAtomObject (jf, { feedURLFn = toXMLURL } = {}) {
  if (typeof jf === 'string') {
    throw new TypeError('jsonfeed-to-atom: expected a parsed JSON Feed object; use JSON.parse() on raw JSON text')
  }
  const { title, version, feed_url: feedURL } = jf
  if (!title) throw new Error('jsonfeed-to-atom: missing title')
  if (version !== JSON_FEED_VERSION) throw new Error('jsonfeed-to-atom: JSON Feed version 1.1 required')
  if (!feedURL) throw new Error('jsonfeed-to-atom: missing feed_url')

  const atomFeedURL = feedURLFn(feedURL, jf)
  const now = new Date()
  const fallbackDate = now.toISOString()
  const authors = getAuthors(jf)
  const firstAuthor = authors[0]
  const icon = jf.favicon || jf.icon

  /** @type {AtomLink[]} */
  const links = [
    { '@rel': 'self', '@type': 'application/atom+xml', '@href': atomFeedURL },
    { '@rel': 'alternate', '@type': 'application/json', '@href': feedURL }
  ]
  if (jf.home_page_url) links.push({ '@rel': 'alternate', '@type': 'text/html', '@href': jf.home_page_url })
  if (jf.next_url) links.push({ '@rel': 'next', '@href': toXMLURL(jf.next_url) })

  /** @type {string | undefined} */
  let mostRecentlyUpdated
  const entries = jf.items?.map(item => {
    const updated = latestDate(item.date_modified, item.date_published)
    mostRecentlyUpdated = latestDate(mostRecentlyUpdated, updated)
    const entryAuthors = getAuthors(item)
    // Atom permits only one content element per entry.
    const content = typeof item.content_html === 'string'
      ? { '@type': 'html', '#text': item.content_html }
      : typeof item.content_text === 'string' ? { '@type': 'text', '#text': item.content_text } : undefined
    return omitUndefined({
      '@xml:lang': item.language || undefined,
      id: item.id,
      title: generateTitle(item),
      updated: updated ?? fallbackDate,
      published: item.date_published || undefined,
      author: entryAuthors.length ? entryAuthors : authors,
      content,
      link: getEntryLinks(item),
      summary: item.summary || undefined,
      category: item.tags ? item.tags.map(tag => ({ '@term': tag })) : undefined
    })
  })

  return {
    feed: omitUndefined({
      '@xmlns': 'http://www.w3.org/2005/Atom',
      '@xml:lang': jf.language || undefined,
      title,
      id: atomFeedURL,
      updated: mostRecentlyUpdated ?? fallbackDate,
      link: links,
      author: authors,
      generator: {
        '@uri': packageInfo.homepage,
        '@version': packageInfo.version,
        '#text': packageInfo.name
      },
      icon: icon || undefined,
      logo: jf.icon || undefined,
      rights: firstAuthor ? `© ${now.getFullYear()} ${firstAuthor.name}` : undefined,
      subtitle: jf.description || undefined,
      entry: entries?.length ? entries : undefined
    })
  }
}

/**
 * @template T
 * @typedef {{ [K in keyof T as undefined extends T[K] ? never : K]: T[K] } &
 *   { [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined> }} WithoutUndefined
 */

/**
 * Omit unset fields without changing element order or removing empty strings, arrays, or zeroes.
 * @template {Record<string, unknown>} T
 * @param {T} object
 * @returns {WithoutUndefined<T>}
 */
function omitUndefined (object) {
  for (const key in object) {
    if (Object.hasOwn(object, key) && object[key] === undefined) delete object[key]
  }
  return /** @type {WithoutUndefined<T>} */ (object)
}

/** @param {string} url */
function toXMLURL (url) {
  return url.replace(/\.json\b/, '.xml')
}

/** @param {{ authors?: Author[], author?: Author }} object */
function getAuthors ({ authors, author }) {
  return (authors ?? (author ? [author] : [])).flatMap(({ name, url }) => {
    const atomName = name || url
    return atomName ? [omitUndefined({ name: atomName, uri: url || undefined })] : []
  })
}

/**
 * @param {string | undefined} first
 * @param {string | undefined} second
 * @returns {string | undefined}
 */
function latestDate (first, second) {
  if (!first) return second
  if (!second) return first
  return Date.parse(second) > Date.parse(first) ? second : first
}

/** @param {Item} item */
function getEntryLinks (item) {
  /** @type {AtomLink[]} */
  const links = []
  if (item.url && item.external_url) {
    // Preserve the existing link-blog behavior: feed readers open the external URL.
    links.push({ '@rel': 'alternate', '@href': item.external_url })
    links.push({ '@rel': 'related', '@href': item.url })
  } else if (item.url) {
    links.push({ '@rel': 'alternate', '@href': item.url })
  } else if (item.external_url) {
    links.push({ '@rel': 'related', '@href': item.external_url })
  }
  for (const attachment of item.attachments ?? []) {
    /** @type {AtomLink} */
    const enclosure = {
      '@rel': 'enclosure',
      '@type': attachment.mime_type,
      '@href': attachment.url
    }
    if (attachment.size_in_bytes != null) enclosure['@length'] = attachment.size_in_bytes
    links.push(enclosure)
  }
  return links
}
