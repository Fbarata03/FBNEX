// Decides how to build a repository: its own Dockerfile, or a generated one for a detected stack.
// Pure: it only reads files through `read(path)` (returns the text, or null when missing), so it is
// tested without Docker.

export const APP_PORT = 8080;

const STATIC_SERVER = 'npm install --global serve@14.2.4';

/** Returns { runtime, dockerfile } where dockerfile is null when the repository has its own. */
export function detectBuild(read) {
  if (read('Dockerfile') !== null) return { runtime: 'dockerfile', dockerfile: null };

  const pkgText = read('package.json');
  if (pkgText !== null) {
    const pkg = parseJson(pkgText, 'package.json');
    // A package.json with only tooling (no start, no build) next to an index.html is a static site.
    const tooling = !pkg.scripts?.start && !pkg.scripts?.build && !pkg.main;
    if (!(tooling && read('index.html') !== null)) return { runtime: 'node', dockerfile: nodeDockerfile(pkg, read) };
  }

  const requirements = read('requirements.txt');
  if (requirements !== null || read('pyproject.toml') !== null) return { runtime: 'python', dockerfile: pythonDockerfile(read, requirements !== null) };

  if (read('go.mod') !== null) return { runtime: 'go', dockerfile: goDockerfile() };

  if (read('index.html') !== null) return { runtime: 'static', dockerfile: staticDockerfile() };

  throw new Error('Could not tell how to build this repository. Add a Dockerfile, or a package.json, requirements.txt, go.mod or index.html at its root.');
}

function parseJson(text, name) {
  try { return JSON.parse(text); } catch { throw new Error(`${name} is not valid JSON.`); }
}

function nodeDockerfile(pkg, read) {
  const scripts = pkg.scripts ?? {};
  const pnpm = read('pnpm-lock.yaml') !== null;
  const yarn = !pnpm && read('yarn.lock') !== null;
  const install = pnpm ? 'corepack enable && pnpm install --frozen-lockfile'
    : yarn ? 'corepack enable && yarn install --frozen-lockfile'
    : read('package-lock.json') !== null ? 'npm ci'
    : 'npm install';
  const runner = pnpm ? 'pnpm' : yarn ? 'yarn' : 'npm';
  const build = scripts.build ? `RUN ${runner} run build\n` : '';

  if (!scripts.start && scripts.build) {
    // A front-end build with no server of its own: serve the first output folder that exists.
    return `FROM node:22-alpine
WORKDIR /app
ENV PORT=${APP_PORT}
COPY . .
RUN ${install}
${build}RUN ${STATIC_SERVER}
EXPOSE ${APP_PORT}
CMD ["sh", "-c", "for d in dist build out public .; do if [ -d \\"$d\\" ]; then exec serve \\"$d\\" -l tcp://0.0.0.0:$PORT; fi; done"]
`;
  }

  let start;
  if (scripts.start) start = `CMD ["${runner}", "start"]`;
  else {
    const entry = pkg.main ?? ['server.js', 'index.js', 'app.js'].find((f) => read(f) !== null);
    if (!entry) throw new Error('package.json has no start script and no server.js, index.js or app.js. Add "start" to its scripts.');
    start = `CMD ["node", ${JSON.stringify(entry)}]`;
  }
  return `FROM node:22-alpine
WORKDIR /app
ENV PORT=${APP_PORT}
COPY . .
RUN ${install}
${build}ENV NODE_ENV=production
EXPOSE ${APP_PORT}
${start}
`;
}

function pythonDockerfile(read, hasRequirements) {
  const procfile = read('Procfile');
  const web = procfile?.split(/\r?\n/).find((l) => /^web:/.test(l))?.slice(4).trim();
  let start;
  if (web) start = `CMD ["sh", "-c", ${JSON.stringify(`exec ${web}`)}]`;
  else {
    const entry = ['main.py', 'app.py', 'server.py'].find((f) => read(f) !== null);
    if (!entry) throw new Error('No Procfile "web:" line and no main.py, app.py or server.py. Add a Procfile such as: web: gunicorn app:app --bind 0.0.0.0:$PORT');
    start = `CMD ["python", ${JSON.stringify(entry)}]`;
  }
  const install = hasRequirements ? 'RUN pip install --no-cache-dir -r requirements.txt' : 'RUN pip install --no-cache-dir .';
  return `FROM python:3.12-slim
WORKDIR /app
ENV PORT=${APP_PORT} PYTHONUNBUFFERED=1
COPY . .
${install}
EXPOSE ${APP_PORT}
${start}
`;
}

function goDockerfile() {
  return `FROM golang:1.23-alpine AS build
WORKDIR /src
COPY . .
RUN go build -o /out/app .

FROM alpine:3.20
COPY --from=build /out/app /app
ENV PORT=${APP_PORT}
EXPOSE ${APP_PORT}
CMD ["/app"]
`;
}

// nginx, like any static host, redirects /folder to /folder/ so relative links inside it work.
// The official image turns the template into its config, filling in ${PORT} at start.
function staticDockerfile() {
  return `FROM nginx:1.27-alpine
COPY . /usr/share/nginx/html
COPY <<'CONF' /etc/nginx/templates/default.conf.template
server {
  listen \${PORT};
  root /usr/share/nginx/html;
  absolute_redirect off;
  location / { try_files $uri $uri/ =404; }
}
CONF
ENV PORT=${APP_PORT}
EXPOSE ${APP_PORT}
`;
}
