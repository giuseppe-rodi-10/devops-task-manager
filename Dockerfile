# STAGE 1: Build
# FROM specifica l'immagine base da cui partire
# node:22-alpine è una versione leggera di Linux con Node.js 22 (LTS "Jod",
# supportata fino ad aprile 2027) preinstallato
FROM node:22-alpine AS builder

# WORKDIR imposta la directory di lavoro dentro il container
WORKDIR /app

# Copiamo solo package.json prima, per sfruttare la cache di Docker
# Se package.json non cambia, Docker riusa il layer delle dipendenze
COPY package*.json ./

# Installiamo le dipendenze
RUN npm ci --only=production

# STAGE 2: Production
# Partiamo da una nuova immagine pulita
FROM node:22-alpine

# Pacchetti di sistema aggiornati alle versioni con fix di sicurezza
# disponibili nel repository Alpine al momento della build (es. busybox)
RUN apk update && apk upgrade --no-cache

# Creiamo un utente non-root per sicurezza
# (non vogliamo che l'app giri come amministratore)
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# A runtime il container esegue solo "node server.js", mai npm: rimuoviamo
# npm/npx/corepack dall'immagine finale. Non è codice nostro da patchare,
# ma superficie d'attacco inutile — ed è anche la fonte di tutti i CVE
# rilevati da Trivy in CI (dipendenze interne di npm stesso: tar, semver,
# sigstore, promzard, postcss-selector-parser, picomatch).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

WORKDIR /app

# Copiamo le dipendenze dallo stage precedente
COPY --from=builder /app/node_modules ./node_modules

# Copiamo il codice dell'applicazione
COPY --chown=nodejs:nodejs server.js ./
COPY --chown=nodejs:nodejs package*.json ./

# Cambiamo utente
USER nodejs

# Esponiamo la porta 3000 (documentazione, non apre realmente la porta)
EXPOSE 3000

# Comando da eseguire quando il container parte
CMD ["node", "server.js"]