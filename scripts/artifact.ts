// Builds the one-file page: the demo with its script and the recorded answer inlined, since a published page may not
// call other hosts. Run: bun scripts/artifact.ts [out.html]
// (It writes to demo-dist/, not dist/: dist/ is the glasses app's build, and everything in it is packed.)
import { FILES, slim } from './recorded.ts'

const root = new URL('..', import.meta.url).pathname

export async function buildPage(minify = true): Promise<string> {
  const build = await Bun.build({ entrypoints: [`${root}demo/main.ts`], target: 'browser', minify })
  if (!build.success) throw new Error(build.logs.map(String).join('\n'))
  const js = (await build.outputs[0]!.text()).replaceAll('</script', '<\\/script')
  const rec: Record<string, unknown> = {}
  for (const f of FILES) rec[f] = slim(await Bun.file(`${root}fixtures/${f}`).json())      // by file: two places stand on one answer
  const data = JSON.stringify(rec).replaceAll('</', '<\\/')
  const html = (await Bun.file(`${root}demo/index.html`).text()).replace('<script src="./main.js"></script>', () => `<script>window.__RECORDED__=${data}</script>\n<script>${js}</script>`)
  if (!html.includes('__RECORDED__')) throw new Error('the script tag was not found in demo/index.html')
  return html
}

if (import.meta.main) {
  const out = process.argv[2] ?? `${root}demo-dist/ride-radar-demo.html`
  const html = await buildPage()
  await Bun.write(out, html)
  console.log(`${out}  ${(html.length / 1024).toFixed(0)} KB`)
}
