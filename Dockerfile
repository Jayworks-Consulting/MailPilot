# MailPilot in a container (works on Render, Fly.io, Railway, any VPS with Docker).
# Needs ONE persistent disk mounted at /data (your clients' databases live there).
FROM node:24-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    MAILPILOT_DATA=/data
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Run exactly ONE copy of this container: sign-ins and sending live in this process, and the database is a single file.
CMD ["node", "server.js"]
