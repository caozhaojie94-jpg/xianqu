/* 将 src/ 下的 HTML、CSS、JS 内联成单文件 leisure-games.html。
 * 用法：node build-web.js
 */
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const read = (name) => fs.readFileSync(path.join(root, 'src', name), 'utf8');

let output = read('index.html')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${read('styles.css')}\n  </style>`)
  .replace('<link rel="stylesheet" href="casino.css">', () => `<style>\n${read('casino.css')}\n  </style>`)
  .replace('<link rel="stylesheet" href="casino-v2.css">', () => `<style>\n${read('casino-v2.css')}\n  </style>`)
  .replace('<link rel="stylesheet" href="casino-v3.css">', () => `<style>\n${read('casino-v3.css')}\n  </style>`)
  .replace('<link rel="stylesheet" href="rank.css">', () => `<style>\n${read('rank.css')}\n  </style>`)
  .replace('<script src="core.js"></script>', () => `<script>\n${read('core.js')}\n  </script>`)
  .replace('<script src="casino-core.js"></script>', () => `<script>\n${read('casino-core.js')}\n  </script>`)
  .replace('<script src="casino-app.js"></script>', () => `<script>\n${read('casino-app.js')}\n  </script>`)
  .replace('<script src="vendor/three.min.js"></script>', () => `<script>\n${read('vendor/three.min.js')}\n  </script>`)
  .replace('<script src="pool3d.js"></script>', () => `<script>\n${read('pool3d.js')}\n  </script>`)
  .replace('<script src="app.js"></script>', () => `<script>\n${read('app.js')}\n  </script>`);

output = output.replace(
  '<!DOCTYPE html>',
  () => '<!DOCTYPE html>\n<!-- 闲趣 · 单文件离线版。直接双击即可运行，不需要服务器或网络。 -->'
);

fs.writeFileSync(path.join(root, 'leisure-games.html'), output, 'utf8');
console.log(`built leisure-games.html (${Buffer.byteLength(output)} bytes)`);
