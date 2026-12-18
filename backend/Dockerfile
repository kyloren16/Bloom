FROM node:22-alpine AS deps
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --omit=dev
FROM node:22-alpine
ENV NODE_ENV=production PORT=3000
WORKDIR /app
RUN addgroup -S bloom && adduser -S bloom -G bloom
RUN mkdir -p /var/lib/bloom && chown bloom:bloom /var/lib/bloom
COPY --from=deps /app/node_modules ./node_modules
COPY backend/ ./backend/
COPY src/data/morth_blackspots.json ./src/data/morth_blackspots.json
COPY src/data/national_highways.json ./src/data/national_highways.json
USER bloom
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","backend/server.js"]
