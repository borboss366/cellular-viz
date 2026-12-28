// Sample for docs-list.test.mjs: a local module a test imports with double quotes, exporting a folder constant.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
