import {
  APPLE_PODCASTS_CATEGORIES_URL,
  applePodcastCategories
} from './apple-podcast-categories.js'
import { validateChannel as generatedValidateChannel, validateItem as generatedValidateItem } from './apple-podcast-validation.js'
import { generateTitle } from './generate-title.js'
import {
  getSubtitle,
  getSummary,
  secondsToHMS,
  truncateUTF8
} from './itunes-fields.js'
import { getAuthorName } from './json-feed-author.js'

/** @import { ValidateFunction } from 'ajv' */
/** @import { Attachment, Item, JSONFeed } from './json-feed-types.d.ts' */
/** @import { ITunesCategory, ITunesChannelData, ITunesItemData } from './podcast-types.d.ts' */

export { APPLE_PODCASTS_CATEGORIES_URL }
export const APPLE_PODCASTS_REQUIREMENTS_URL = 'https://podcasters.apple.com/support/823-podcast-requirements'

/** @type {Pick<ValidateFunction, 'errors'> & ((data: unknown) => boolean)} */
const validateChannel = generatedValidateChannel
/** @type {typeof validateChannel} */
const validateItem = generatedValidateItem

/**
 * @typedef {object} ApplePodcastOptions
 * @property {string[] | null} category
 * @property {boolean} legacyITunesTags
 */

/**
 * @typedef {JSONFeed & {
 *   _itunes?: ITunesChannelData,
 *   items: (Item & { _itunes?: ITunesItemData })[]
 * }} ApplePodcastFeed
 */

/**
 * @param {ApplePodcastFeed} feed
 * @param {ApplePodcastOptions} options
 * @param {boolean} [hasAttachment]
 * @returns {Record<string, any>}
 */
export function buildApplePodcastChannel (feed, options, hasAttachment) {
  const data = /** @type {ITunesChannelData} */ (feed['_itunes'] || {})
  const categories = resolveCategories(data, options.category)
  validateApplePodcastChannel(feed, data, categories, hasAttachment)
  const categoryNodes = categories.map(({ category, subcategory }) => {
    validateApplePodcastCategory(category, subcategory)
    return {
      '@text': category,
      'itunes:category': subcategory ? { '@text': subcategory } : null
    }
  })

  const current = {
    'itunes:title': data.title,
    'itunes:author': data.author || getAuthorName(feed),
    'itunes:type': data.type === 'serial' ? 'serial' : 'episodic',
    'itunes:image': { '@href': data.image },
    'itunes:category': categoryNodes,
    'itunes:explicit': data.explicit ? 'true' : 'false',
    'itunes:block': data.block ? 'Yes' : null,
    'itunes:complete': data.complete ? 'Yes' : null,
    'itunes:new-feed-url': data.new_feed_url
  }

  if (!options.legacyITunesTags) return current

  const summary = getSummary(feed)
  return {
    ...current,
    'itunes:summary': summary,
    'itunes:subtitle': getSubtitle(feed, summary),
    'itunes:owner': {
      'itunes:name': data.owner?.name || getAuthorName(feed),
      'itunes:email': data.owner?.email
    }
  }
}

/**
 * @param {Item & Record<string, any>} item
 * @param {ApplePodcastFeed} feed
 * @param {Attachment} attachment
 * @param {ApplePodcastOptions} options
 * @param {string} [title]
 * @returns {Record<string, any>}
 */
export function buildApplePodcastItem (item, feed, attachment, options, title) {
  const data = /** @type {ITunesItemData} */ (item['_itunes'] || {})
  validateApplePodcastItem(item, feed, attachment, data)
  const duration = data.duration ??
    (attachment.duration_in_seconds !== undefined
      ? secondsToHMS(attachment.duration_in_seconds)
      : null)

  const current = {
    'itunes:episodeType': data.episode_type || 'full',
    'itunes:title': data.title || (title ?? generateTitle(item)),
    'itunes:image': data.image || item.image
      ? { '@href': data.image || item.image }
      : null,
    'itunes:duration': duration,
    'itunes:episode': data.episode,
    'itunes:season': data.season,
    'itunes:block': data.block ? 'Yes' : null,
    'itunes:explicit': data.explicit === undefined
      ? null
      : data.explicit ? 'true' : 'false'
  }

  if (!options.legacyITunesTags) return current

  const summary = getSummary(item)
  return {
    ...current,
    'itunes:author': data.author || getAuthorName(item) || getAuthorName(feed),
    'itunes:subtitle': getSubtitle(item, summary),
    'itunes:summary': summary,
    'itunes:isClosedCaptioned': data.is_closed_captioned ? 'Yes' : null
  }
}

/**
 * @param {ApplePodcastFeed} feed
 * @param {ITunesChannelData} data
 * @param {ITunesCategory[]} categories
 * @param {boolean | undefined} hasAttachment
 */
function validateApplePodcastChannel (feed, data, categories, hasAttachment) {
  if (!validateChannel({ description: feed.description, image: data.image, explicit: data.explicit, categories })) {
    const issue = validateChannel.errors?.[0]
    const field = issue?.instancePath || `/${issue?.params['missingProperty']}`
    switch (field) {
      case '/description':
        throw appleError(!feed.description ? 'missing podcast description' : 'podcast description must be a string')
      case '/image':
        throw appleError(!data.image ? 'missing _itunes.image show artwork URL' : '_itunes.image show artwork URL must be a string')
      case '/explicit':
        throw appleError(issue?.keyword === 'required' ? 'missing _itunes.explicit boolean' : '_itunes.explicit must be a boolean')
      case '/categories':
        if (issue?.keyword === 'minItems') throw appleError('missing Apple Podcasts category')
        if (issue?.keyword === 'maxItems') throw appleError('Apple Podcasts accepts at most two categories')
        break
    }
    throw appleError(`invalid Apple Podcasts categories at ${field}: ${issue?.message}`)
  }
  if (!(hasAttachment ?? feed.items?.some(item => item.attachments?.length))) {
    throw appleError('podcast requires at least one item with an attachment')
  }
}

/**
 * @param {Item & Record<string, any>} item
 * @param {ApplePodcastFeed} feed
 * @param {Attachment} attachment
 * @param {ITunesItemData} data
 */
function validateApplePodcastItem (item, feed, attachment, data) {
  const { episode, season } = data
  if (validateItem({ attachment, episode, season, serial: feed['_itunes']?.type === 'serial' })) return

  const issue = validateItem.errors?.[0]
  switch (issue?.instancePath) {
    case '/episode':
      throw appleError(`item ${item.id} episode must be a positive integer`)
    case '/season':
      throw appleError(`item ${item.id} season must be a positive integer`)
    case '/attachment/size_in_bytes':
      throw appleError(`item ${item.id} enclosure size_in_bytes must be a non-negative integer`)
  }
  if (issue?.keyword === 'required' && issue.params['missingProperty'] === 'episode') {
    throw appleError(`serial podcast item ${item.id} requires _itunes.episode`)
  }
  throw appleError(`item ${item.id} enclosure requires url, mime_type, and size_in_bytes`)
}

/**
 * @param {ITunesChannelData} data
 * @param {string[] | null} fallback
 * @returns {ITunesCategory[]}
 */
function resolveCategories (data, fallback) {
  if (data.categories?.length) return data.categories

  const category = data.category || fallback?.[0]
  if (!category) return []

  const subcategory = data.category ? data.subcategory : fallback?.[1]
  /** @type {ITunesCategory} */
  const pair = { category }
  if (subcategory) pair.subcategory = subcategory
  return [pair]
}

/** @param {string} category @param {string | undefined} subcategory */
function validateApplePodcastCategory (category, subcategory) {
  if (!Object.hasOwn(applePodcastCategories, category)) {
    throw new Error(`jsonfeed-to-rss: unsupported Apple Podcasts category ${category}; see ${APPLE_PODCASTS_CATEGORIES_URL}`)
  }
  if (subcategory && !applePodcastCategories[category]?.includes(subcategory)) {
    throw new Error(`jsonfeed-to-rss: unsupported Apple Podcasts subcategory ${category} > ${subcategory}; see ${APPLE_PODCASTS_CATEGORIES_URL}`)
  }
}

/**
 * @param {string} message
 * @returns {Error}
 */
function appleError (message) {
  return new Error(`jsonfeed-to-rss: ${message}; see ${APPLE_PODCASTS_REQUIREMENTS_URL}`)
}

/**
 * Apply Apple's 4,000-byte limit to a podcast description.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function truncateApplePodcastDescription (value) {
  return truncateUTF8(value, 4000)
}
