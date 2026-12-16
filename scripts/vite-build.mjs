// Build the client and server bundles with the production JSX runtime.
// The repo .env sets a development mode for the local server, so set NODE_ENV
// before Vite resolves its config.

process.env.NODE_ENV = 'production';

const { build } = await import('vite');

await build();

await build({
  logLevel: 'warn',
  build: {
    ssr: 'src/entry-server.jsx',
    outDir: 'dist-ssr',
    emptyOutDir: true
  }
});
