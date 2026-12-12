import { create } from 'xmlbuilder2'
import jsonfeedToAtomObject from './jsonfeed-to-atom-object.js'
import jsonfeedToRSSObject from './jsonfeed-to-rss-object.js'

/** @import { AtomJSONFeed, JsonFeedToAtomOptions } from './jsonfeed-to-atom-object.js' */
/** @import { JSONFeedWithExtensions, JsonFeedToRSSOptions } from './jsonfeed-to-rss-object.js' */

/** @typedef {(JsonFeedToRSSOptions & { format?: 'rss' }) | (JsonFeedToAtomOptions & { format: 'atom' })} JsonFeedOutputOptions */

/**
 * Convert a parsed JSON Feed 1.1 object to Atom when requested.
 * @overload
 * @param {AtomJSONFeed} jsonfeed
 * @param {JsonFeedToAtomOptions & { format: 'atom' }} options
 * @returns {string}
 */
/**
 * Convert a parsed JSON Feed 1.1 object to RSS by default.
 * @overload
 * @param {JSONFeedWithExtensions} jsonfeed
 * @param {JsonFeedToRSSOptions & { format?: 'rss' }} [options]
 * @returns {string}
 */
/**
 * @param {AtomJSONFeed | JSONFeedWithExtensions} jsonfeed
 * @param {JsonFeedOutputOptions} [options]
 * @returns {string}
 */
export function jsonfeedToRSS (jsonfeed, options) {
  if (options?.format === 'atom') return jsonfeedToAtom(jsonfeed, options)
  if (options?.format !== undefined && options.format !== 'rss') {
    throw new TypeError('jsonfeed-to-rss: format must be rss or atom')
  }
  return serialize(jsonfeedToRSSObject(/** @type {JSONFeedWithExtensions} */ (jsonfeed), options))
}

/**
 * @param {AtomJSONFeed} jsonfeed
 * @param {JsonFeedToAtomOptions} [options]
 * @returns {string}
 */
export function jsonfeedToAtom (jsonfeed, options) {
  return serialize(jsonfeedToAtomObject(jsonfeed, options))
}

/** @param {Record<string, unknown>} feed */
function serialize (feed) {
  // xmlbuilder2 decodes references on object input and preserves entity-looking
  // ampersands on output. Protect literal ampersands through both passes.
  const source = JSON.stringify(feed, (_key, value) =>
    typeof value === 'string' ? value.replaceAll('&', '&amp;amp;') : value)
  return create({
    version: '1.0',
    encoding: 'utf-8',
    invalidCharReplacement: '',
    convert: { text: '#text' }
  }, source).end({ prettyPrint: true })
}

export default jsonfeedToRSS
