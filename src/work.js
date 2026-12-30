// The slow part of checking a file. It runs in a worker, so that the page never freezes, or in the page itself if there is no worker.
import { whatIsIt } from './kinds.js';
import { scan } from './scan.js';

/** job: { file or bytes, name, rules, commandRules, tools, limits, sample }. say(share, files) tells how far it is: share is null while it opens packed files.
 * Gives { r, hash }, or { trouble } from PROBLEMS, or { what } when it is not a program. */
export async function examine({ file, bytes, name, rules, commandRules, tools, limits, sample }, say) {
  try { bytes ||= new Uint8Array(await file.arrayBuffer()); } catch { return { trouble: 'memory' }; }
  let r;
  try { r = await scan(bytes, name, rules, say, limits, commandRules, tools); } catch (e) {
    if (e.stopped) throw e;
    if (e instanceof RangeError && /alloc|memory|array length/i.test(e.message)) return { trouble: 'memory' };
    return e.why === 'empty' ? { trouble: 'empty' } : { what: whatIsIt(bytes, name) };
  }
  const hash = sample || !globalThis.crypto?.subtle ? '' : Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  // Only what the report shows goes back, not the bytes
  const { size, opened, full, unread, map, made, library, arch, signed, programs, archive, items, files, about } = r.exe;
  return { hash, r: { ...r, exe: { size, opened, full, unread, map, made, library, arch, signed, archive, items, about, files: files?.length, programs: programs.map(p => ({ name: p.name, blind: p.exe.blind })) } } };
}
