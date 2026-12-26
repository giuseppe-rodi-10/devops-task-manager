const express = require('express');
const { Pool } = require('pg');
const redis = require('redis');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware per parsare JSON
app.use(express.json());

// Configurazione PostgreSQL
// process.env.* legge le variabili d'ambiente (valori configurabili dall'esterno)
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'taskdb',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'password'
});

// Configurazione Redis
const redisClient = redis.createClient({
  socket: {
    host: process.env.REDIS_HOST || 'localhost',
    port: process.env.REDIS_PORT || 6379
  }
});

// Connessione a Redis
redisClient.connect().catch(console.error);

// Route di health check (per verificare che l'app funzioni)
app.get('/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date() });
});

// Route per ottenere tutti i task
app.get('/tasks', async (req, res) => {
  try {
    // Prima controlla la cache Redis
    const cached = await redisClient.get('tasks');
    if (cached) {
      console.log('Risposta dalla cache');
      return res.json(JSON.parse(cached));
    }

    // Se non è in cache, interroga il database
    const result = await pool.query('SELECT * FROM tasks ORDER BY id');
    
    // Salva in cache per 60 secondi
    await redisClient.setEx('tasks', 60, JSON.stringify(result.rows));
    
    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Errore nel recuperare i task' });
  }
});

// Route per creare un nuovo task
app.post('/tasks', async (req, res) => {
  try {
    const { title, description } = req.body;
    const result = await pool.query(
      'INSERT INTO tasks (title, description) VALUES ($1, $2) RETURNING *',
      [title, description]
    );
    
    // Invalida la cache quando aggiungiamo un task
    await redisClient.del('tasks');
    
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Errore nella creazione del task' });
  }
});

// Inizializzazione del database
async function initDatabase() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('Database inizializzato');
  } catch (error) {
    console.error('Errore inizializzazione database:', error);
  }
}

// Graceful shutdown: in Kubernetes, ogni rolling update/scale-down manda
// SIGTERM e aspetta terminationGracePeriodSeconds prima del SIGKILL.
// Senza questo handler le connessioni a Postgres/Redis vengono chiuse di colpo.
function shutdown(signal) {
  return async () => {
    console.log(`${signal} ricevuto, chiusura in corso...`);
    server.close(async () => {
      try {
        await pool.end();
        await redisClient.quit();
      } catch (error) {
        console.error('Errore durante la chiusura:', error);
      } finally {
        process.exit(0);
      }
    });
  };
}

process.on('SIGTERM', shutdown('SIGTERM'));
process.on('SIGINT', shutdown('SIGINT'));

let server;

// Avvio del server (solo se eseguito direttamente, non quando importato dai test)
if (require.main === module) {
  server = app.listen(PORT, async () => {
    console.log(`Server in ascolto sulla porta ${PORT}`);
    await initDatabase();
  });
}

module.exports = { app, pool, redisClient, initDatabase };