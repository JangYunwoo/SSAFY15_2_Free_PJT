// 차량 꾸미기 테스트 공용: shared 자산을 fs 로 읽는 템플릿 · fixture 읽기
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTemplate } from '../src/vehicle/template.js';

export const SHARED = new URL('../../shared/vehicle-customization/', import.meta.url);
export const sharedJson = (rel) => JSON.parse(readFileSync(new URL(rel, SHARED), 'utf8'));
export const fsBytes = async (url) => new Uint8Array(await readFile(String(url).startsWith('file:') ? fileURLToPath(url) : url));

let tpl = null;
export const template = () => (tpl ??= loadTemplate({ loadBytes: fsBytes }));

export const VEHICLE = '3f0c2a54-8d1e-4b6a-9c2f-0a1b2c3d4e5f';
