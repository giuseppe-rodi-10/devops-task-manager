# devops-task-manager

Task API (Node.js/Express) con Postgres e Redis come cache — progetto usato per
mostrare, in modo verificabile, come porto un'app containerizzata dal laptop
a Kubernetes: Docker multi-stage, Compose per lo sviluppo locale, manifest K8s
"a mano", lo stesso stack come chart Helm, e una pipeline CI/CD su GitHub
Actions con test, build, scan di sicurezza e validazione dei manifest.

Non è un prodotto in vendita: è un repo dimostrativo, pensato per essere letto
riga per riga.

## Stack

| Livello | Scelta | Perché |
|---|---|---|
| App | Node.js 22 (LTS "Jod", supportata fino ad aprile 2027), Express 4 | LTS attiva, non l'ultimissima 26 per restare su una base matura |
| DB | PostgreSQL 17 (alpine) | Major stabile; non la 19 (uscita a novembre 2026, troppo recente per un default) |
| Cache | Redis 8 (alpine) | Dalla v8 Redis offre di nuovo AGPLv3 come opzione, oltre a RSALv2/SSPL — per self-hosting come qui va bene |
| Container | Docker multi-stage, utente non-root, npm/npx/corepack rimossi dall'immagine finale | Immagine finale senza toolchain di build, nessun processo come root, nessun binario non usato a runtime |
| Orchestrazione | Manifest K8s "raw" (`k8s/`) + chart Helm equivalente (`helm/task-manager/`) | Due modi comuni di fare la stessa cosa, utile per far vedere entrambi |
| CI/CD | GitHub Actions (`.github/workflows/ci.yml`) | Test con servizi reali, build immagine, scan Trivy, validazione manifest su cluster kind effimero |

## Architettura

```
            ┌─────────────┐      ┌──────────────┐
  client ──▶│  task-api   │◀────▶│    Redis     │  cache GET /tasks (TTL 60s)
            │ (Express)   │      └──────────────┘
            │             │
            │             │◀────▶┌──────────────┐
            └─────────────┘      │  PostgreSQL  │  tabella tasks
                                  └──────────────┘
```

Endpoint:
- `GET /health` — liveness/readiness, nessuna dipendenza esterna
- `GET /tasks` — legge da cache Redis, fallback su Postgres (e ripopola la cache)
- `POST /tasks` — scrive su Postgres, invalida la cache

## Avvio locale (Docker Compose)

```bash
cp .env.example .env
# modifica DB_PASSWORD in .env
docker compose up --build
curl http://localhost:3000/health
```

## Test

```bash
npm ci
# richiede Postgres+Redis raggiungibili (es. docker compose up -d postgres redis)
npm test
```

In CI (`.github/workflows/ci.yml`) i test girano con servizi Postgres/Redis
reali avviati come `services:` del job, non mock — incluso un test
d'integrazione `POST /tasks` + `GET /tasks`.

## Deploy su Kubernetes

### Manifest diretti

```bash
cp k8s/secret.example.yaml k8s/secret.yaml   # poi modifica la password, non committare
kubectl apply -f k8s/secret.yaml
kubectl apply -k k8s/
```

### Chart Helm (stesso stack, templatizzato)

```bash
helm install task-manager helm/task-manager \
  --set-string secrets.dbPassword=<password-vera>
kubectl port-forward svc/task-manager-task-manager-api 3000:80
```

## Limiti noti (dichiarati, non nascosti)

- **Postgres a 1 replica, senza operator**: va bene per demo/sviluppo. In
  produzione userei un servizio gestito (RDS, Cloud SQL) o un operator
  (CloudNativePG) — non questo Deployment.
- **HPA richiede `metrics-server`**: l'oggetto `HorizontalPodAutoscaler` si
  applica anche senza, ma non scala finché il cluster non ha un metrics
  server installato (non incluso di default su kind/minikube).
- **`k8s/secret.example.yaml` è un placeholder**, non un secret reale. In
  produzione: secret manager esterno (External Secrets Operator + Vault/AWS
  Secrets Manager), non un `Secret` in chiaro nel repository.
- **Graceful shutdown**: `server.js` gestisce `SIGTERM`/`SIGINT` chiudendo le
  connessioni a Postgres/Redis prima di uscire — necessario perché Kubernetes
  manda `SIGTERM` a ogni rolling update o scale-down e poi un `SIGKILL` dopo
  `terminationGracePeriodSeconds` (impostato a 20s nei manifest).

## Pipeline CI/CD

Tre job in sequenza (`.github/workflows/ci.yml`):

1. **test** — `npm test` contro Postgres 17 e Redis 8 reali (service
   containers del job).
2. **build-and-scan** — build dell'immagine Docker, scan con
   [Trivy](https://github.com/aquasecurity/trivy), risultati caricati su
   GitHub Code Scanning. L'action `aquasecurity/trivy-action` è pinnata a un
   commit SHA (non a un tag): a marzo 2026 un attacco alla supply chain ha
   compromesso 76 dei 77 tag di quel repo con malware che rubava credenziali —
   pinnare le action di terze parti a SHA, non a tag mobili, evita questo
   rischio specifico.
   La prima scansione ha trovato ~30 CVE HIGH: tutti nelle dipendenze interne
   di `npm` stesso (bundlato in `node:22-alpine` ma mai invocato a runtime,
   dato che il container esegue solo `node server.js`). Rimossi npm/npx/
   corepack dall'immagine finale invece di ignorare l'alert — zero CVE
   CRITICAL/HIGH dopo la correzione (verificato anche in locale con
   `trivy image`).
3. **validate-k8s** — cluster [kind](https://kind.sigs.k8s.io/) effimero in
   CI: applica la kustomization in `k8s/`, verifica il rollout di
   Postgres/Redis, esegue `helm lint` e `helm template` sul chart.

## Cosa manca volutamente

Nessuna feature aggiunta solo per "riempire" il repo: niente autenticazione,
niente API versioning, niente message queue — l'app fa una cosa sola (task
CRUD con cache) per lasciare spazio a infrastruttura e pipeline, che sono il
punto del progetto.
