import { createInterface } from 'node:readline';

if (process.argv[2] === 'exit') process.exit(1);
console.log(JSON.stringify({
	type: 'ready',
	revision: process.argv[2] === 'bad-identity' ? 'wrong' : 'bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff',
	dims: 1024,
	device: 'cpu',
}));
createInterface({ input: process.stdin }).on('line', (line) => {
	const req = JSON.parse(line);
	if (req.text === 'fail') console.log(JSON.stringify({ id: req.id, error: 'inference failed' }));
	else console.log(JSON.stringify({ id: req.id, vector: req.type === 'text' ? [req.maxTokens] : [Buffer.from(req.data, 'base64').length] }));
});
