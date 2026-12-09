# The Shoot server, as Fly.io runs it (fly.toml at the repo root). Built from the repo root,
# because the server uses packages/shared. Node runs the TypeScript as it is: no build step.
FROM node:26-slim

WORKDIR /app

# Only the server's packages, not the apps'. npm checks the lock file against every workspace,
# so their package.json files come along. Copied before the code, so a code change doesn't
# install everything again.
COPY package.json package-lock.json ./
COPY apps/customer/package.json apps/customer/
COPY apps/seller/package.json apps/seller/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
COPY server/package.json server/
RUN npm ci --workspace server --omit=dev && npm cache clean --force

COPY packages/shared packages/shared
COPY server server

WORKDIR /app/server
# As root: Fly mounts the volume (DATA_DIR) owned by root, and each app is its own small VM.
CMD ["node", "src/main.ts"]
