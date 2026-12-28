# Builds the React app, then serves it from the Express backend.
FROM node:22-alpine AS frontend
WORKDIR /app/Frontend
COPY Frontend/package*.json ./
RUN npm ci
COPY Frontend/ ./
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/Backend
COPY Backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY Backend/ ./
COPY --from=frontend /app/Frontend/dist /app/Frontend/dist
USER node
EXPOSE 5000
CMD ["node", "server.js"]
