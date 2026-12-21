// Publishing without GitHub, like Netlify Drop: the site's files arrive as a ZIP, a chosen folder
// or a folder dropped on the page. Folders are zipped in the browser (JSZip, pinned, loaded only
// when needed); the ZIP is described with the same rules as a repository (inspect.js).
import { describe, hasAppFile, pickAppFolder, TEXT_FILES, siteName } from './inspect.js';

const JSZIP = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm';
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const SKIP = /(^|\/)(\.git|node_modules|\.DS_Store|__MACOSX|Thumbs\.db)(\/|$)/;

let zipLib = null;
const loadZip = async () => (zipLib ??= (await import(JSZIP)).default);

/** Zips a list of { path, file } (paths relative to the chosen folder). */
async function zipFiles(entries) {
  const JSZip = await loadZip();
  const zip = new JSZip();
  for (const { path, file } of entries) if (!SKIP.test(path)) zip.file(path, file);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** From <input type="file" webkitdirectory>: a FileList with webkitRelativePath set. */
export function zipFolderInput(fileList) {
  return zipFiles([...fileList].map((file) => ({ path: file.webkitRelativePath || file.name, file })));
}

/** From a drag and drop: one ZIP file, or folders and files read through the entries API. */
export async function filesFromDrop(dataTransfer) {
  const items = [...dataTransfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (items.length === 1 && items[0].isFile && /\.zip$/i.test(items[0].name)) {
    return new Promise((resolve, reject) => items[0].file((file) => resolve({ blob: file, name: file.name }), reject));
  }
  const entries = [];
  const walk = (entry, prefix) => new Promise((resolve, reject) => {
    if (entry.isFile) { entry.file((file) => { entries.push({ path: prefix + entry.name, file }); resolve(); }, reject); return; }
    const reader = entry.createReader();
    const readAll = () => reader.readEntries(async (batch) => {
      if (!batch.length) { resolve(); return; }
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      readAll();
    }, reject);
    readAll();
  });
  for (const item of items) await walk(item, '');
  if (!entries.length) throw new Error('Nothing to upload: drop a folder or a ZIP file.');
  return { blob: await zipFiles(entries), name: items.length === 1 ? items[0].name : 'site' };
}

/** What FBNEX will do with a ZIP: the same description as for a repository. */
export async function describeZip(blob, name) {
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error('The files are larger than 50 MB. Leave out videos or large images, or publish from GitHub.');
  const JSZip = await loadZip();
  let zip;
  try { zip = await JSZip.loadAsync(blob); } catch { throw new Error('This file is not a ZIP FBNEX can open.'); }
  const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir && !SKIP.test(p));
  if (!paths.length) throw new Error('The ZIP is empty.');
  // A ZIP of a folder holds that folder: look inside it, like the engine does.
  const tops = new Set(paths.map((p) => p.split('/')[0]));
  const root = tops.size === 1 && paths.every((p) => p.includes('/')) ? `${[...tops][0]}/` : '';
  const inside = (prefix) => paths.filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).map((p) => p.slice(prefix.length));
  let appRoot = root;
  let files = inside(root);
  // The app may sit in one folder of what was dropped (site/, frontend/…), like the engine finds it.
  if (!hasAppFile(files)) {
    const dirNames = [...new Set(paths.filter((p) => p.startsWith(root) && p.slice(root.length).includes('/')).map((p) => p.slice(root.length).split('/')[0]))];
    const folder = pickAppFolder(files, dirNames.map((name) => ({ name, names: inside(`${root}${name}/`) })));
    if (folder) { appRoot = `${root}${folder}/`; files = inside(appRoot); }
  }
  const texts = {};
  for (const n of TEXT_FILES.filter((f) => files.includes(f))) texts[n] = await zip.file(appRoot + n).async('string');
  const found = describe(files, (n) => texts[n] ?? null);
  if (appRoot !== root && found.ok) found.notes.unshift(`The app is in the folder ${appRoot.slice(root.length, -1)}/. FBNEX builds it from there.`);
  const base = (root.replace(/\/$/, '') || name.replace(/\.zip$/i, '') || 'site');
  return { ...found, source: 'upload', blob, fileName: name, fullName: `${paths.length} ${paths.length === 1 ? 'file' : 'files'}`, suggestedName: siteName(`x/${base}`) };
}
