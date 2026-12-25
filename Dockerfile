FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production DB_PATH=/data/ndr-rescue.db
COPY package.json ./
COPY src ./src
# Runs as root, because hosts such as Railway mount the /data volume for root only.
# Node runs directly, not through npm, so that it gets the stop signal.
CMD ["node", "src/index.js"]
