// Make `import 'mcp-app-kit/...'` resolve to this checkout from folders with their own
// package.json (templates/react), the way it will once the template is scaffolded and installed.
import { existsSync, lstatSync, symlinkSync } from 'node:fs'
const link = new URL('../node_modules/mcp-app-kit', import.meta.url)
if (!existsSync(link) && !(() => { try { return lstatSync(link).isSymbolicLink() } catch { return false } })()) {
  symlinkSync('..', link, 'dir')
  console.log('linked node_modules/mcp-app-kit -> .')
}
