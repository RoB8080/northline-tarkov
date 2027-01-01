import {hydrate} from './storage'
import {browserFeed} from './browser-feed'
await hydrate()
await browserFeed.restore()
await import('../main')
