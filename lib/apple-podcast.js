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
/** Apple's RSS feed requirements, linked from validation errors. */
export const APPLE_PODCASTS_REQUIREMENTS_URL = 'https://podcasters.apple.com/support/823-podcast-requirements'

/** @type {Pick<ValidateFunction, 'errors'> & ((data: unknown) => boolean)} */
const validateChannel = generatedValidateChannel
/** @type {typeof validateChannel} */
const validateItem = generatedValidateItem

/**
 * RSS converter options shared by the Apple Podcasts builders.
 * @typedef {object} ApplePodcastOptions
 * @property {string[] | null} category The fallback Apple category and optional subcategory, in that order.
 * @property {boolean} legacyITunesTags Whether to emit historical iTunes tags alongside the current profile.
 */

/**
 * JSON Feed with optional Apple Podcasts metadata on the show and its episodes.
 * @typedef {JSONFeed & {
 *   _itunes?: ITunesChannelData,
 *   items: (Item & { _itunes?: ITunesItemData })[]
 * }} ApplePodcastFeed
 */

/**
 * Validate show metadata and build the channel-level `itunes:*` tags.
 *
 * @param {ApplePodcastFeed} feed The source feed and its show-level metadata.
 * @param {ApplePodcastOptions} options Category fallback and legacy tag settings.
 * @param {boolean} [hasAttachment] A precomputed attachment check. If omitted, scan the feed's items.
 * @returns {Record<string, any>} Channel fields for the RSS object builder.
 * @throws {Error} If required show metadata, categories, or attachments are missing or invalid.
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
 * Validate an episode and build its item-level `itunes:*` tags.
 *
 * @param {Item & Record<string, any>} item The source item and its episode metadata.
 * @param {ApplePodcastFeed} feed The parent feed, used for show type and legacy author fallback.
 * @param {Attachment} attachment The attachment selected as the RSS enclosure.
 * @param {ApplePodcastOptions} options Controls whether to include legacy tags.
 * @param {string} [title] The already-generated RSS title, reused when no Apple-specific title is set.
 * @returns {Record<string, any>} Episode fields for the RSS object builder.
 * @throws {Error} If enclosure metadata or episode numbering fails validation, or no title can be generated.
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
 * Check required show fields and confirm at least one item declares an attachment.
 * Category names are checked separately against Apple's published list.
 *
 * @param {ApplePodcastFeed} feed The source feed, including its description and items.
 * @param {ITunesChannelData} data The resolved show metadata.
 * @param {ITunesCategory[]} categories The category pairs selected for output.
 * @param {boolean | undefined} hasAttachment The precomputed attachment check, if available.
 * @throws {Error} If the show fails validation.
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
 * Check enclosure attributes and numbering, including required episode numbers for serial shows.
 *
 * @param {Item & Record<string, any>} item The source item, used to identify the episode in errors.
 * @param {ApplePodcastFeed} feed The parent feed, used to determine whether the show is serial.
 * @param {Attachment} attachment The attachment selected as the RSS enclosure.
 * @param {ITunesItemData} data The episode's Apple Podcasts metadata.
 * @throws {Error} If the episode fails validation.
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
 * Prefer explicit category pairs, then legacy show fields, then the converter's fallback pair.
 *
 * @param {ITunesChannelData} data Show metadata containing current or legacy category fields.
 * @param {string[] | null} fallback The fallback category followed by an optional subcategory.
 * @returns {ITunesCategory[]} Category pairs in output order, or an empty array if none are configured.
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

/**
 * Check that Apple accepts the category and that the subcategory belongs to it.
 *
 * @param {string} category The Apple RSS category name.
 * @param {string | undefined} subcategory The optional Apple RSS subcategory name.
 * @throws {Error} If either name is unsupported.
 */
function validateApplePodcastCategory (category, subcategory) {
  if (!Object.hasOwn(applePodcastCategories, category)) {
    throw new Error(`jsonfeed-to-rss: unsupported Apple Podcasts category ${category}; see ${APPLE_PODCASTS_CATEGORIES_URL}`)
  }
  if (subcategory && !applePodcastCategories[category]?.includes(subcategory)) {
    throw new Error(`jsonfeed-to-rss: unsupported Apple Podcasts subcategory ${category} > ${subcategory}; see ${APPLE_PODCASTS_CATEGORIES_URL}`)
  }
}

/**
 * Create a validation error that links to Apple's RSS requirements.
 *
 * @param {string} message A description of the validation failure.
 * @returns {Error} The converter-prefixed error with a requirements link.
 */
function appleError (message) {
  return new Error(`jsonfeed-to-rss: ${message}; see ${APPLE_PODCASTS_REQUIREMENTS_URL}`)
}

/**
 * Apply Apple's 4,000-byte limit to a podcast description.
 *
 * @param {unknown} value The description to truncate without splitting a Unicode code point.
 * @returns {string | null} The original or truncated description, or `null` for non-string input.
 */
export function truncateApplePodcastDescription (value) {
  return truncateUTF8(value, 4000)
}
