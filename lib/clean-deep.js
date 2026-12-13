/**
 * Remove empty strings, arrays, objects, null, and undefined recursively.
 * Preserve false, zero, and NaN values.
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function cleanDeep (value) {
  if (Array.isArray(value)) {
    const cleaned = []
    for (const item of value) {
      const result = cleanDeep(item)
      if (!isEmpty(result)) cleaned.push(result)
    }
    return /** @type {T} */ (cleaned)
  }

  if (!isPlainObject(value)) return value

  /** @type {[string, unknown][]} */
  const entries = []
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue
    const result = cleanDeep(value[key])
    if (!isEmpty(result)) entries.push([key, result])
  }
  return /** @type {T} */ (Object.fromEntries(entries))
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isEmpty (value) {
  return value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0) ||
    (isPlainObject(value) && Object.keys(value).length === 0)
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject (value) {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
