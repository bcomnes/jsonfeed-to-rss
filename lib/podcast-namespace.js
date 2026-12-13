/** @import { Author, Item, JSONFeed } from './json-feed-types.d.ts' */
/** @import {
 *   PodcastAlternateEnclosure,
 *   PodcastBlock,
 *   PodcastChannelData,
 *   PodcastChat,
 *   PodcastContentLink,
 *   PodcastFunding,
 *   PodcastImage,
 *   PodcastItemData,
 *   PodcastLicense,
 *   PodcastLiveItem,
 *   PodcastLocation,
 *   PodcastPerson,
 *   PodcastRemoteItem,
 *   PodcastSeason,
 *   PodcastEpisode,
 *   PodcastSocialInteract,
 *   PodcastText,
 *   PodcastValue,
 *   PodcastValueRecipient,
 *   PodcastValueTimeSplit
 * } from './podcast-types.d.ts' */

/**
 * JSON Feed with optional show-level Podcasting 2.0 metadata.
 * @typedef {JSONFeed & { _podcast?: PodcastChannelData }} PodcastFeed
 */

/** Namespace URI declared on RSS documents that emit podcast tags. */
export const PODCAST_NAMESPACE_URL = 'https://podcastindex.org/namespace/1.0'
/** Pinned specification revision used by this converter and its validation errors. */
export const PODCAST_NAMESPACE_SPEC_URL = 'https://github.com/Podcastindex-org/podcast-namespace/blob/d4036dcb1047ad654682e1142734e3acf2c13f37/docs/1.0.md'

/**
 * Build the Podcasting 2.0 tags for an RSS channel.
 * Use JSON Feed authors when no explicit podcast people list is provided.
 *
 * @param {PodcastFeed} feed The source feed and its show-level podcast metadata.
 * @returns {Record<string, any>} The namespaced channel fields for the RSS serializer.
 * @throws {Error} If the show GUID or nested podcast metadata fails validation.
 */
export function buildPodcastChannel (feed) {
  const data = /** @type {PodcastChannelData} */ (feed['_podcast'] || {})
  validatePodcastGuid(data.guid)

  return {
    'podcast:locked': data.locked
      ? node(booleanValue(data.locked.value), { owner: data.locked.owner })
      : null,
    'podcast:funding': map(data.funding, buildFunding),
    'podcast:person': data.people ? map(data.people, buildPerson) : authorsToPeopleNodes(feed.authors),
    'podcast:location': map(data.locations, buildLocation),
    'podcast:license': data.license ? buildLicense(data.license) : null,
    'podcast:guid': data.guid,
    'podcast:medium': data.medium,
    'podcast:trailer': map(data.trailers, trailer => node(trailer.title, {
      url: trailer.url,
      pubdate: trailer.published,
      length: trailer.length,
      type: trailer.type,
      season: trailer.season
    })),
    'podcast:value': map(data.values, buildValue),
    'podcast:liveItem': map(data.live_items, buildLiveItem),
    'podcast:socialInteract': map(data.social_interactions, buildSocialInteract),
    'podcast:block': map(data.blocks, buildBlock),
    'podcast:txt': map(data.text, buildText),
    'podcast:remoteItem': map(data.remote_items, buildRemoteItem),
    'podcast:podroll': data.podroll?.length
      ? { 'podcast:remoteItem': data.podroll.map(buildRemoteItem) }
      : null,
    'podcast:updateFrequency': data.update_frequency
      ? node(data.update_frequency.label, {
        complete: optionalBoolean(data.update_frequency.complete),
        dtstart: data.update_frequency.start,
        rrule: data.update_frequency.rrule
      })
      : null,
    'podcast:podping': data.podping
      ? { '@usesPodping': 'true' }
      : null,
    'podcast:chat': data.chat ? buildChat(data.chat) : null,
    'podcast:publisher': data.publisher
      ? { 'podcast:remoteItem': buildRemoteItem(data.publisher) }
      : null,
    'podcast:image': map(data.images, buildImage)
  }
}

/**
 * Build the Podcasting 2.0 tags for an RSS item.
 * Fall back to iTunes season and episode numbers when the corresponding podcast metadata is absent.
 *
 * @param {Item & Record<string, any>} item The source item, including any podcast and iTunes metadata.
 * @returns {Record<string, any>} The namespaced item fields for the RSS serializer.
 * @throws {Error} If nested podcast metadata fails validation.
 */
export function buildPodcastItem (item) {
  const data = /** @type {PodcastItemData} */ (item['_podcast'] || {})
  const itunes = item['_itunes'] || {}
  /** @type {PodcastSeason | null} */
  const season = data.season || (itunes.season ? { number: itunes.season } : null)
  /** @type {PodcastEpisode | null} */
  const episode = data.episode || (itunes.episode ? { number: itunes.episode } : null)

  return {
    'podcast:transcript': map(data.transcripts, transcript => attributes({
      url: transcript.url,
      type: transcript.type,
      language: transcript.language,
      rel: transcript.rel
    })),
    'podcast:chapters': data.chapters
      ? attributes({ url: data.chapters.url, type: data.chapters.type })
      : null,
    'podcast:soundbite': map(data.soundbites, soundbite => node(soundbite.title, {
      startTime: soundbite.start_time,
      duration: soundbite.duration
    })),
    'podcast:person': data.people ? map(data.people, buildPerson) : authorsToPeopleNodes(item.authors),
    'podcast:funding': map(data.funding, buildFunding),
    'podcast:location': map(data.locations, buildLocation),
    'podcast:season': season
      ? node(season.number, { name: season.name })
      : null,
    'podcast:episode': episode
      ? node(episode.number, { display: episode.display })
      : null,
    'podcast:license': data.license ? buildLicense(data.license) : null,
    'podcast:alternateEnclosure': map(data.alternate_enclosures, buildAlternateEnclosure),
    'podcast:contentLink': map(data.content_links, buildContentLink),
    'podcast:socialInteract': map(data.social_interactions, buildSocialInteract),
    'podcast:txt': map(data.text, buildText),
    'podcast:value': map(data.values, buildValue),
    'podcast:chat': data.chat ? buildChat(data.chat) : null,
    'podcast:image': map(data.images, buildImage)
  }
}

/**
 * Build a live item with its broadcast window, enclosure, and fallback links.
 *
 * @param {PodcastLiveItem} liveItem The scheduled or active event and its media metadata.
 * @returns {Record<string, any>}
 */
function buildLiveItem (liveItem) {
  return {
    ...attributes({
      status: liveItem.status,
      start: liveItem.start,
      end: liveItem.end
    }),
    title: liveItem.title,
    description: liveItem.description,
    link: liveItem.link,
    guid: node(liveItem.guid, { isPermaLink: optionalBoolean(liveItem.guid_is_permalink) }),
    enclosure: attributes({
      url: liveItem.enclosure.url,
      type: liveItem.enclosure.type,
      length: liveItem.enclosure.length
    }),
    'podcast:person': map(liveItem.people, buildPerson),
    'podcast:alternateEnclosure': map(liveItem.alternate_enclosures, buildAlternateEnclosure),
    'podcast:contentLink': liveItem.content_links.map(buildContentLink),
    'podcast:funding': map(liveItem.funding, buildFunding),
    'podcast:location': map(liveItem.locations, buildLocation),
    'podcast:transcript': map(liveItem.transcripts, transcript => attributes({
      url: transcript.url,
      type: transcript.type,
      language: transcript.language,
      rel: transcript.rel
    })),
    'podcast:chapters': liveItem.chapters
      ? attributes({ url: liveItem.chapters.url, type: liveItem.chapters.type })
      : null,
    'podcast:soundbite': map(liveItem.soundbites, soundbite => node(soundbite.title, {
      startTime: soundbite.start_time,
      duration: soundbite.duration
    })),
    'podcast:season': liveItem.season
      ? node(liveItem.season.number, { name: liveItem.season.name })
      : null,
    'podcast:episode': liveItem.episode
      ? node(liveItem.episode.number, { display: liveItem.episode.display })
      : null,
    'podcast:license': liveItem.license ? buildLicense(liveItem.license) : null,
    'podcast:socialInteract': map(liveItem.social_interactions, buildSocialInteract),
    'podcast:txt': map(liveItem.text, buildText),
    'podcast:value': map(liveItem.values, buildValue),
    'podcast:chat': liveItem.chat ? buildChat(liveItem.chat) : null,
    'podcast:image': map(liveItem.images, buildImage)
  }
}

/**
 * Build an alternate enclosure with one or more sources and optional integrity information.
 *
 * @param {PodcastAlternateEnclosure} enclosure An alternate rendition and its source URLs.
 * @returns {Record<string, any>}
 * @throws {Error} If no source is supplied.
 */
function buildAlternateEnclosure (enclosure) {
  if (!enclosure.sources.length) throw podcastError('alternate enclosure requires at least one source')

  return {
    ...attributes({
      type: enclosure.type,
      length: enclosure.length,
      bitrate: enclosure.bitrate,
      height: enclosure.height,
      lang: enclosure.language,
      title: enclosure.title,
      rel: enclosure.rel,
      codecs: enclosure.codecs,
      default: optionalBoolean(enclosure.default)
    }),
    'podcast:source': enclosure.sources.map(source => attributes({
      uri: source.uri,
      contentType: source.content_type
    })),
    'podcast:integrity': enclosure.integrity
      ? attributes({ type: enclosure.integrity.type, value: enclosure.integrity.value })
      : null
  }
}

/**
 * Build a value block containing payment recipients and optional time splits.
 *
 * @param {PodcastValue} value The payment method, recipients, and time-specific overrides.
 * @returns {Record<string, any>}
 * @throws {Error} If the value block has no recipients or a time split is invalid.
 */
function buildValue (value) {
  if (!value.recipients.length) throw podcastError('value requires at least one recipient')

  return {
    ...attributes({
      type: value.type,
      method: value.method,
      suggested: value.suggested
    }),
    'podcast:valueRecipient': value.recipients.map(buildValueRecipient),
    'podcast:valueTimeSplit': map(value.time_splits, buildValueTimeSplit)
  }
}

/**
 * Build a time split that routes value to local recipients or a single remote item.
 *
 * @param {PodcastValueTimeSplit} split The time window and its recipient or remote-item override.
 * @returns {Record<string, any>}
 * @throws {Error} If both destination types or neither destination type are provided.
 */
function buildValueTimeSplit (split) {
  if (Boolean(split.remote_item) === Boolean(split.recipients?.length)) {
    throw podcastError('value time split requires recipients or one remote item')
  }

  return {
    ...attributes({
      startTime: split.start_time,
      duration: split.duration,
      remoteStartTime: split.remote_start_time,
      remotePercentage: split.remote_percentage
    }),
    'podcast:valueRecipient': map(split.recipients, buildValueRecipient),
    'podcast:remoteItem': split.remote_item ? buildRemoteItem(split.remote_item) : null
  }
}

/**
 * Serialize a payment recipient and its share of a value block or time split.
 *
 * @param {PodcastValueRecipient} recipient
 * @returns {Record<string, any>}
 */
function buildValueRecipient (recipient) {
  return attributes({
    type: recipient.type,
    address: recipient.address,
    split: recipient.split,
    name: recipient.name,
    customKey: recipient.custom_key,
    customValue: recipient.custom_value,
    fee: optionalBoolean(recipient.fee)
  })
}

/**
 * Serialize a reference to a remote feed or episode using the supplied identifiers.
 *
 * @param {PodcastRemoteItem} item
 * @returns {Record<string, any>}
 */
function buildRemoteItem (item) {
  return attributes({
    feedGuid: item.feed_guid,
    feedUrl: item.feed_url,
    itemGuid: item.item_guid,
    medium: item.medium,
    title: item.title
  })
}

/**
 * Use the person’s name as element text and serialize their role, group, image, and URL as attributes.
 *
 * @param {PodcastPerson} person
 * @returns {Record<string, any>}
 */
function buildPerson (person) {
  return node(person.name, {
    role: person.role,
    group: person.group,
    img: person.image,
    href: person.url
  })
}

/**
 * Build a labeled link to a funding page.
 *
 * @param {PodcastFunding} funding
 * @returns {Record<string, any>}
 */
function buildFunding (funding) {
  return node(funding.label, { url: funding.url })
}

/**
 * Build a location tag, normalizing the country code to uppercase when supplied.
 *
 * @param {PodcastLocation} location
 * @returns {Record<string, any>}
 */
function buildLocation (location) {
  return node(location.name, {
    rel: location.rel,
    geo: location.geo,
    osm: location.osm,
    country: location.country?.toUpperCase()
  })
}

/**
 * Build a license tag with a lowercase identifier and an optional URL.
 *
 * @param {PodcastLicense} license
 * @returns {Record<string, any>}
 */
function buildLicense (license) {
  return node(license.identifier.toLowerCase(), { url: license.url })
}

/**
 * Build a labeled link to external content, such as a live broadcast page.
 *
 * @param {PodcastContentLink} link
 * @returns {Record<string, any>}
 */
function buildContentLink (link) {
  return node(link.label, { href: link.url })
}

/**
 * Build a social interaction tag; the disabled protocol does not need a destination.
 *
 * @param {PodcastSocialInteract} interaction The protocol, destination, and optional account metadata.
 * @returns {Record<string, any>}
 * @throws {Error} If an enabled protocol has no URI.
 */
function buildSocialInteract (interaction) {
  if (interaction.protocol !== 'disabled' && !interaction.uri) {
    throw podcastError(`social interaction using ${interaction.protocol} requires a uri`)
  }

  return attributes({
    protocol: interaction.protocol,
    uri: interaction.uri,
    accountId: interaction.account_id,
    accountUrl: interaction.account_url,
    priority: interaction.priority
  })
}

/**
 * Serialize the block decision as `yes` or `no`, optionally scoped to a service ID.
 *
 * @param {PodcastBlock} block
 * @returns {Record<string, any>}
 */
function buildBlock (block) {
  return node(booleanValue(block.value), { id: block.id })
}

/**
 * Build an extension text tag with an optional purpose.
 *
 * @param {PodcastText} text
 * @returns {Record<string, any>}
 */
function buildText (text) {
  return node(text.value, { purpose: text.purpose })
}

/**
 * Serialize the connection metadata for a podcast chat room.
 *
 * @param {PodcastChat} chat
 * @returns {Record<string, any>}
 */
function buildChat (chat) {
  return attributes({
    server: chat.server,
    protocol: chat.protocol,
    accountId: chat.account_id,
    space: chat.space
  })
}

/**
 * Serialize an image URL and its optional accessibility, dimensions, and usage metadata.
 *
 * @param {PodcastImage} image
 * @returns {Record<string, any>}
 */
function buildImage (image) {
  return attributes({
    href: image.url,
    alt: image.alt,
    'aspect-ratio': image.aspect_ratio,
    width: image.width,
    height: image.height,
    type: image.type,
    purpose: image.purpose
  })
}

/**
 * Build fallback podcast person nodes from named JSON Feed authors.
 * Authors without a name are skipped.
 *
 * @param {Author[] | undefined} authors The JSON Feed authors in source order.
 * @returns {Record<string, any>[] | null} The person nodes, or `null` when no named authors are available.
 */
function authorsToPeopleNodes (authors) {
  if (!authors?.length) return null
  /** @type {ReturnType<typeof buildPerson>[]} */
  const nodes = []
  authors.forEach(({ name, url, avatar }) => {
    if (!name) return
    /** @type {PodcastPerson} */
    const person = { name }
    if (url) person.url = url
    if (avatar) person.image = avatar
    nodes.push(buildPerson(person))
  })
  return nodes.length ? nodes : null
}

/**
 * Check the format of a supplied show-level GUID without deriving or verifying it against a feed URL.
 *
 * @param {string | undefined} guid The optional show GUID, not an episode identifier.
 * @throws {Error} If a nonempty GUID is not in UUIDv5 format.
 */
function validatePodcastGuid (guid) {
  if (guid && !/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(guid)) {
    throw podcastError('podcast guid must be a UUIDv5')
  }
}

/**
 * Encode element text for podcast tags that use `yes` and `no`.
 *
 * @param {boolean} value
 * @returns {'yes' | 'no'}
 */
function booleanValue (value) {
  return value ? 'yes' : 'no'
}

/**
 * Encode a boolean attribute while preserving the distinction between `false` and an unset value.
 *
 * @param {boolean | undefined} value
 * @returns {'true' | 'false' | undefined}
 */
function optionalBoolean (value) {
  return value === undefined ? undefined : value ? 'true' : 'false'
}

/**
 * Build an xmlbuilder2 object node containing text and optional attributes.
 *
 * @param {unknown} value The element text.
 * @param {Record<string, unknown>} values Unprefixed attribute names and values.
 * @returns {Record<string, any>}
 */
function node (value, values = {}) {
  return { '#text': value, ...attributes(values) }
}

/**
 * Prefix attribute names with `@` for xmlbuilder2 without changing their values.
 *
 * @param {Record<string, unknown>} values Unprefixed attribute names and values.
 * @returns {Record<string, any>}
 */
function attributes (values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [`@${key}`, value])
  )
}

/**
 * Build repeated elements in source order, omitting the group when no values are supplied.
 *
 * @template T
 * @param {T[] | undefined} values The source entries, if present.
 * @param {(value: T) => Record<string, any>} builder The function that builds one element from an entry.
 * @returns {Record<string, any>[] | null} The built elements, or `null` when the group is absent or empty.
 */
function map (values, builder) {
  return values?.length ? values.map(builder) : null
}

/**
 * Create a validation error with a link to the supported Podcasting 2.0 specification.
 *
 * @param {string} message A description of the validation failure.
 * @returns {Error}
 */
function podcastError (message) {
  return new Error(`jsonfeed-to-rss: ${message}; see ${PODCAST_NAMESPACE_SPEC_URL}`)
}
