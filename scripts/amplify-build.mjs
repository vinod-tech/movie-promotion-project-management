import {build as esbuild} from 'esbuild';
import {execSync} from 'child_process';
import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const amplifyDir = path.join(rootDir, '.amplify-hosting');
const staticDir = path.join(amplifyDir, 'static');
const computeDefaultDir = path.join(amplifyDir, 'compute', 'default');
const distDir = path.join(rootDir, 'dist');

async function main() {
  console.log('1/4 Building React + Vite frontend...');
  execSync('npx vite build', {stdio: 'inherit'});

  console.log('2/4 Preparing .amplify-hosting directory structure...');
  fs.rmSync(amplifyDir, {recursive: true, force: true});
  fs.mkdirSync(staticDir, {recursive: true});
  fs.mkdirSync(computeDefaultDir, {recursive: true});

  if (!fs.existsSync(distDir)) {
    throw new Error('Vite build failed to produce dist/ output.');
  }

  // Copy static assets for CDN serving AND into compute/default/dist for Express SPA fallback
  fs.cpSync(distDir, staticDir, {recursive: true, force: true});
  fs.cpSync(distDir, path.join(computeDefaultDir, 'dist'), {
    recursive: true,
    force: true,
  });

  console.log('3/4 Bundling Express backend for AWS Amplify Compute (nodejs20.x)...');
  await esbuild({
    entryPoints: [path.join(rootDir, 'server.ts')],
    outfile: path.join(computeDefaultDir, 'server.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    sourcemap: false,
    minify: true,
    external: ['vite', 'tsx', 'esbuild', '@tailwindcss/vite', '@vitejs/plugin-react'],
    define: {
      'process.env.NODE_ENV': '"production"',
      'process.env.AMPLIFY_COMPUTE': '"true"',
    },
  });

  fs.writeFileSync(
    path.join(computeDefaultDir, 'package.json'),
    JSON.stringify(
      {
        name: 'moviepromo-amplify-compute',
        private: true,
        main: 'server.cjs',
      },
      null,
      2,
    ),
    'utf-8',
  );

  console.log('4/4 Writing .amplify-hosting/deploy-manifest.json...');
  const manifest = {
    version: 1,
    framework: {
      name: 'express',
      version: '4.21.2',
    },
    routes: [
      {
        path: '/assets/*',
        target: {
          kind: 'Static',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      },
      {
        path: '/src/assets/*',
        target: {
          kind: 'Static',
          cacheControl: 'public, max-age=86400',
        },
      },
      {
        path: '/api/*',
        target: {
          kind: 'Compute',
          src: 'default',
        },
      },
      {
        path: '/*.*',
        target: {
          kind: 'Static',
          cacheControl: 'public, max-age=0, must-revalidate',
        },
        fallback: {
          kind: 'Compute',
          src: 'default',
        },
      },
      {
        path: '/*',
        target: {
          kind: 'Compute',
          src: 'default',
        },
      },
    ],
    computeResources: [
      {
        name: 'default',
        runtime: 'nodejs20.x',
        entrypoint: 'server.cjs',
      },
    ],
  };

  fs.writeFileSync(
    path.join(amplifyDir, 'deploy-manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8',
  );

  console.log('AWS Amplify hosting bundle created in .amplify-hosting/');
}

main().catch((err) => {
  console.error('Amplify build failed:', err);
  process.exit(1);
});
