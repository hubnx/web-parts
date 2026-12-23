// Runs the tools a build needs, each one's words kept in a log.

import {execFileSync, spawn} from 'node:child_process';
import {createWriteStream, readFileSync} from 'node:fs';

/** What a short command prints. A command that fails throws with its own words. */
export const answerOf = (tool: string, args: readonly string[], folder = '.'): string =>
  execFileSync(tool, args, {cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();

/** Runs a long command, its words in `log`. One that fails throws with the lines that say why. */
export function runLogged(tool: string, args: readonly string[], {log, folder = '.', env = {}}: {log: string; folder?: string; env?: Record<string, string>}): Promise<void> {
  const words = createWriteStream(log);
  return new Promise((done, failed) => {
    const child = spawn(tool, args, {cwd: folder, env: {...process.env, ...env}, stdio: ['ignore', 'pipe', 'pipe']});
    child.stdout.pipe(words, {end: false});
    child.stderr.pipe(words, {end: false});
    child.on('error', failed);
    words.on('error', failed);
    child.on('close', code => {
      words.end(() => {
        if (code === 0) return done();
        const lines = readFileSync(log, 'utf8').split('\n');
        const reasons = [...new Set(lines.filter(line => /error[: ]|FAILED|fatal/i.test(line)))].slice(0, 12);
        failed(new Error(`${tool} ended with ${code}. Its words: ${log}\n${(reasons.length ? reasons : lines.slice(-12)).join('\n')}`));
      });
    });
  });
}
