// Deploys this installation (`npm run deploy`): the build, the secrets that are missing (scripts/secrets.js),
// then the Worker at the address in .env (.env.example says what goes there). The address is never in
// wrangler.jsonc, which is the same for every installation.
//
// Without HOMEBASE_DOMAIN in .env nothing is deployed: guessing would put a family's app at a second address,
// where none of its phones are signed in. `--dry-run` builds and asks Wrangler to stop before uploading, and
// touches no secret.

import { execFileSync } from 'node:child_process';

const dryRun = process.argv.includes('--dry-run');
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

try {
	process.loadEnvFile('.env');
} catch {
	// It may come from the environment instead.
}

const domain = process.env.HOMEBASE_DOMAIN?.trim();
if (domain === undefined) {
	console.error('Copy .env.example to .env and set HOMEBASE_DOMAIN first (empty for workers.dev).');
	process.exit(1);
}
if (domain && !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(domain)) {
	console.error('HOMEBASE_DOMAIN is a domain alone, such as home.example.com.');
	process.exit(1);
}

try {
	run('npm', ['run', 'build']);
	if (!dryRun) run('node', ['scripts/secrets.js']);
	run(process.env.WRANGLER ?? 'node_modules/.bin/wrangler', [
		'deploy',
		...(domain ? ['--domains', domain] : []),
		...(dryRun ? ['--dry-run'] : [])
	]);
} catch {
	// What went wrong has already been said.
	process.exitCode = 1;
}
