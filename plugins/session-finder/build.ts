import { buildPlugin } from '../../tools/build-plugin.ts';

// The Host bundle inlines its search libraries (text-search, fuzzysort, pinyin-pro)
// and leaves only the DSH-provided Schemastery instance external.
await buildPlugin({
  root: new URL('./', import.meta.url),
  host: { entry: 'src/host/index.ts', output: 'lib/index.js', external: ['@deepseek-ai/schemastery'] },
  client: {
    entry: 'src/client/index.tsx', output: 'lib/client.js',
    external: ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives'],
  },
});
