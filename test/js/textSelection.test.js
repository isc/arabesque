import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const css = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'styles.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')

// Safari ignores the unprefixed property, and no browser test runs in Safari:
// the buttons carried it alone, which did nothing on the iPad, and every other
// browser behaved.
describe('user-select', () => {
  it('is always written with its -webkit- twin, of the same value', () => {
    const rules = css.match(/[^{}]*\{[^{}]*user-select[^{}]*\}/g)
    expect(rules).not.toBeNull()
    for (const rule of rules) {
      const standard = rule.match(/[^-]user-select:\s*(\w+)/)?.[1]
      const prefixed = rule.match(/-webkit-user-select:\s*(\w+)/)?.[1]
      expect(standard, rule.trim()).toBeDefined()
      expect(prefixed, rule.trim()).toBe(standard)
    }
  })
})
