// A kernel thread of embed-mt.wasm in a Node worker (tests).
import { parentPort } from 'node:worker_threads';
import { runEmbedThread } from '@semanticatlas/engine/embed';

parentPort.once('message', (message) => {
	parentPort.postMessage('started');
	runEmbedThread(message);
});
