// Fetches source code from GitHub: resolves the commit to build and downloads it as a tarball.
// Private repositories need the GitHub App credentials (GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY);
// public ones work without them. Installation tokens live in memory for one build only.
import { createSign } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const API = 'https://api.github.com';
const base64url = (value) => Buffer.from(value).toString('base64url');

function appJwt(appId, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) }))}`;
  const signature = createSign('RSA-SHA256').update(body).sign(privateKey.replace(/\\n/g, '\n'), 'base64url');
  return `${body}.${signature}`;
}

async function github(path, token, accept = 'application/vnd.github+json') {
  const headers = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'fbnex-engine' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API}${path}`, { headers, redirect: 'follow' });
  if (!response.ok) throw new Error(`GitHub ${path.split('?')[0]}: ${response.status} ${(await response.text()).slice(0, 200)}`);
  return response;
}

export async function installationToken(installationId, { appId, privateKey }) {
  if (!installationId || !appId || !privateKey) return null;
  const response = await fetch(`${API}/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${appJwt(appId, privateKey)}`, 'User-Agent': 'fbnex-engine' },
  });
  if (!response.ok) throw new Error(`GitHub installation token: ${response.status}`);
  return (await response.json()).token;
}

/** The full commit SHA of `ref` (a branch, tag or SHA). */
export async function resolveCommit(fullName, ref, token) {
  const response = await github(`/repos/${fullName}/commits/${encodeURIComponent(ref)}`, token, 'application/vnd.github.sha');
  return (await response.text()).trim();
}

/** Downloads the repository at `sha` to `file` (.tar.gz). */
export async function downloadTarball(fullName, sha, token, file) {
  const response = token
    ? await github(`/repos/${fullName}/tarball/${sha}`, token)
    : await fetch(`https://codeload.github.com/${fullName}/tar.gz/${sha}`);
  if (!response.ok) throw new Error(`Downloading ${fullName}@${sha.slice(0, 7)}: ${response.status}. A private repository needs the GitHub App credentials in the engine environment.`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
}
