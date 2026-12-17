import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const copies = [
  {
    src: path.join(rootDir, 'node_modules', 'phaser', 'dist', 'phaser.min.js'),
    dest: path.join(rootDir, 'public', 'vendor', 'phaser.min.js'),
  },
  {
    src: path.join(rootDir, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js'),
    dest: path.join(rootDir, 'public', 'vendor', 'socket.io.min.js'),
  },
  {
    src: path.join(rootDir, 'shared', 'nimLogic.js'),
    dest: path.join(rootDir, 'public', 'shared', 'nimLogic.js'),
  },
];

for (const { src, dest } of copies) {
  if (!fs.existsSync(src)) {
    throw new Error(`No se encontró el archivo fuente requerido: ${src}`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

console.log('Archivos estáticos copiados en public/vendor y public/shared.');
