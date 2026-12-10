import { buildPlugin } from '../../tools/build-plugin.ts';

// The Host half is an empty entry; everything runs in the browser half, which
// takes React and the ui-primitives controls from the DSH module table.
await buildPlugin({
  root: new URL('./', import.meta.url),
  host: { entry: 'src/index.ts', output: 'lib/index.js' },
  client: {
    entry: 'src/client/index.tsx', output: 'lib/client.js',
    external: ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives'],
  },
});
