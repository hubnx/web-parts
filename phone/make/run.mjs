#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// `phone <command>`, run in an app's folder. Node runs TypeScript, but refuses it under node_modules, which is where an
// app has this package: so this file, plain JavaScript, has Node take the types out of the package's own files.
import {readFileSync} from 'node:fs';
import {registerHooks, stripTypeScriptTypes} from 'node:module';
import {fileURLToPath} from 'node:url';

const ourFiles = new URL('../', import.meta.url).href;
registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith(ourFiles) || !url.endsWith('.ts')) return nextLoad(url, context);
    return {format: 'module', shortCircuit: true, source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'))};
  },
});

const {main} = await import('./command.ts');
process.exitCode = await main(process.argv.slice(2));
