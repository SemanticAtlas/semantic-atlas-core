import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createAtlas, type Atlas } from '../src/index';

export const engineWasm = (): Buffer => readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm'));
export const loadAtlas = (): Promise<Atlas> => createAtlas(engineWasm());
