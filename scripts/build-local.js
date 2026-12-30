/**
 * Bundles the application into a folder without the electron-webpack toolchain:
 *
 *   node scripts/build-local.js <output folder>
 *
 * Needs esbuild and the dependencies of package.json (NODE_PATH works too). The
 * folder can replace the content of app.asar, next to addon.node and node_modules.
 */
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outdir = path.resolve(process.argv[2]);
const nodePaths = (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean);
const options = {
  bundle: true,
  loader: { '.js': 'jsx' },
  define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths,
  logLevel: 'warning',
};

const webpackFeatures = {
  name: 'webpack-features',
  setup(build) {
    build.onLoad({ filter: /src\/driver\/index\.js$/ }, () => ({
      contents: `const addon = { exports: {} };
        process.dlopen(addon, require('path').join(__dirname, 'addon.node'));
        export default addon.exports;`,
    }));
    build.onLoad({ filter: /razerdevicemanager\.js$/ }, args => {
      const devices = fs.readdirSync(path.join(root, 'src/devices')).filter(file => file.endsWith('.json'));
      const source = fs.readFileSync(args.path, 'utf8');
      const contents = source.replace(/require\.context\(.*\);/, `(() => {
        const files = {${devices.map(file => `${JSON.stringify(file)}: require('../devices/${file}')`).join(',')}};
        return Object.assign(key => files[key], { keys: () => Object.keys(files) });
      })();`);
      if (contents === source) {
        throw new Error('require.context not found');
      }
      return { contents };
    });
  },
};

Promise.all([
  esbuild.build({
    ...options,
    entryPoints: [path.join(root, 'src/main/index.js')],
    outfile: path.join(outdir, 'main.js'),
    platform: 'node',
    target: 'node12.18',
    external: ['electron', 'electron-json-storage', 'tinycolor2'],
    banner: { js: 'const __static = require("path").join(process.resourcesPath, "static");' },
    plugins: [webpackFeatures],
  }),
  esbuild.build({
    ...options,
    entryPoints: { renderer: path.join(root, 'src/renderer/index.jsx') },
    outdir,
    platform: 'browser',
    format: 'iife',
    target: 'chrome87',
    external: ['electron'],
  }),
]).then(() => {
  fs.renameSync(path.join(outdir, 'renderer.css'), path.join(outdir, 'styles.css'));
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  fs.writeFileSync(path.join(outdir, 'index.html'), html
    .replace('</head>', '<meta charset="utf-8"><link href="styles.css" rel="stylesheet"></head>')
    .replace('</body>', '<script src="renderer.js"></script></body>'));
  const { devDependencies, scripts, build, ...manifest } = require('../package.json');
  fs.writeFileSync(path.join(outdir, 'package.json'), JSON.stringify({ ...manifest, main: 'main.js' }, null, 2));
}).catch(error => {
  console.error(error);
  process.exit(1);
});
