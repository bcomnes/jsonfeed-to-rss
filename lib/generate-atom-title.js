import { compile } from 'html-to-text'

/** @import { Item } from './json-feed-types.d.ts' */

// Keep Atom's HTML rendering distinct from RSS, which skips horizontal rules.
const htmlToAtomText = compile({
  wordwrap: false,
  selectors: [
    { selector: 'a', options: { ignoreHref: true } },
    { selector: 'img', format: 'skip' },
    { selector: 'h1', options: { uppercase: false } },
    { selector: 'h2', options: { uppercase: false } },
    { selector: 'h3', options: { uppercase: false } },
    { selector: 'h4', options: { uppercase: false } },
    { selector: 'h5', options: { uppercase: false } },
    { selector: 'h6', options: { uppercase: false } }
  ]
})

/**
 * Generate the required Atom title for a JSON Feed item.
 *
 * @param {Item} item
 * @returns {string}
 */
export default function generateTitle (item) {
  if (item.title) return item.title
  if (item.summary) return truncate(item.summary)
  if (item.content_text) return truncate(item.content_text)
  if (item.content_html) return truncate(htmlToAtomText(item.content_html))
  throw new Error(`jsonfeed-to-atom: can't generate a title for entry ${item.id}`)
}

/** @param {string} text */
function truncate (text) {
  const firstLine = (text.split('\n', 1)[0] ?? '').trim()
  const characters = [...firstLine]
  return characters.length > 100 ? characters.slice(0, 100).join('') + '…' : firstLine
}
