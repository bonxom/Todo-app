# Stage 1: Build the application
FROM node:22-alpine AS builder

RUN corepack enable

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

# Admin console navigation is a build-time setting; default is off.
ARG VITE_ADMIN_CONSOLE_ENABLED=false
ENV VITE_ADMIN_CONSOLE_ENABLED=${VITE_ADMIN_CONSOLE_ENABLED}

RUN pnpm run build

# Stage 2: Serve the application with Nginx

FROM nginx:alpine AS production
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]