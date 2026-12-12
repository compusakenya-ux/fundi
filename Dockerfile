# ==============================================================================
# Fundi-Sena — Kenya 3D BIM & House Construction Cost Estimator
# Multi-stage Web Container (pkmombasa/fundi-sena)
# ==============================================================================

# Stage 1: Build static web bundle (skipping Electron binary download for speed)
FROM node:22-alpine AS builder

WORKDIR /app

ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    ELECTRON_BUILDER_ALLOW_UNRESOLVED_DEPENDENCIES=true \
    CI=true

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --no-audit --no-fund; \
    else \
      npm install --no-audit --no-fund; \
    fi

COPY tsconfig.json vite.config.ts tailwind.config.js postcss.config.js index.html ./
COPY public ./public
COPY src ./src

RUN npm run build:web

# Stage 2: Serve production SPA via lean Nginx
FROM nginx:1.27-alpine AS runtime

LABEL org.opencontainers.image.title="Fundi-Sena" \
      org.opencontainers.image.description="Fundi-Sena — Kenya 2D/3D BIM & House Construction Cost Estimator" \
      org.opencontainers.image.vendor="pkmombasa"

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:80/healthz >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
